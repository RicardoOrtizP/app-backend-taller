import type { EntityManager, Repository } from "typeorm";
import { AppDataSource } from "../../../config/data-source.js";
import {
  BadRequestError,
  NotFoundError,
  ValidationError,
} from "../../../errors/http-errors.js";
import {
  resolveOrCreateCustomer,
  toPublicCustomer,
} from "../../customers/services/customer.service.js";
import type { PublicCustomer } from "../../customers/types/customers.types.js";
import type { CreateOrderDto } from "../dtos/create-order.dto.js";
import { OrderItemEntity } from "../entities/order-item.entity.js";
import { OrderEntity } from "../entities/order.entity.js";
import {
  canTransition,
  KANBAN_STATUSES,
  phoneForWhatsApp,
  RFC_PATTERN,
  type OrderStatus,
} from "../types/order.types.js";
import {
  computeItemSubtotal,
  computeOrderTotals,
  formatFolio,
  generateFolio,
} from "./orders.pricing.js";
import { CustomerEntity } from "../../customers/entities/customer.entity.js";
import type { CreateOrderItemDto } from "../dtos/create-order-item.dto.js";
import { ProductEntity } from "../../inventory/entities/product.entity.js";
import { applyStockChange } from "../../inventory/services/inventory.service.js";
import {
  createCreditForOrder,
  replanCreditForOrder,
} from "../../credits/services/credit.service.js";
import type { ListOrdersQueryDto } from "../dtos/list-order-query.dto.js";
import { pageSkip, toPage, type Page } from "../../../common/pagination.js";
import { dateRangeBounds } from "../../../common/utils/date-range.js";
import type { OrderHistoryQueryDto } from "../dtos/order-history-query.dto.js";
import type { RankingQueryDto } from "../dtos/ranking-query.dto.js";
import { AppError } from "../../../errors/AppError.js";
import type { QuoteOrderDto } from "../dtos/quote-order.dto.js";
import type { UpdateOrderDto } from "../dtos/update-order.dto.js";
import { CreditEntity } from "../../credits/entities/credit.entity.js";
import { notifyOrderDelivered } from "../../../realtime/notifications.js";
import { recordCashIncomeIfOpen } from "../../cash/services/cash.service.js";
import { FolioCounterEntity } from "../entities/folio-counter.entity.js";

const EDITABLE_STATUSES: readonly OrderStatus[] = [
  "PENDIENTE",
  "EN_DISENO",
  "CORTE_IMPRESION",
  "ARMADO",
] as const;

/**
 * Forma pública de un pedido, justo lo que necesita el panel (y lo que el bot le resume al cliente). Los articulos salen
 * ordenados por posicion, y el cliente anidado, para que el frontend no tenga que hace una segunda llamada.
 */
export interface PublicOrderItem {
  id: string;
  position: number;
  baseType: string;
  name: string | null;
  description: string;
  quantity: number;
  size: string | null;
  material: string | null;
  color: string | null;
  productId: string | null;
  unitPriceCents: number | null;
  subtotalCents: number | null;
}

export interface PublicOrder {
  id: string;
  folio: string;
  customer: PublicCustomer;
  channel: string;
  status: OrderStatus;
  expectedDeliveryDate: string | null;
  deliveredAt: Date | null;
  referenceSource: string;
  paymentType: string;
  subtotalCents: number;
  discountType: string;
  discountPercent: number | null;
  discountCents: number;
  ivaCents: number;
  totalCents: number;
  depositCents: number;
  balanceCents: number;
  needsInvoice: boolean;
  billingRazonSocial: string | null;
  billingRfc: string | null;
  billingRegimenFiscal: string | null;
  billingUsoCfdi: string | null;
  createdByUserId: string | null;
  items: PublicOrderItem[];
  createdAt: Date;
  updatedAt: Date;
}
// toPublicOrderItem - convertir articulo a público: arma la forma que ve el panel de un articulo del pedido
export function toPublicOrderItem(item: OrderItemEntity): PublicOrderItem {
  return {
    id: item.id,
    position: item.position,
    baseType: item.baseType,
    name: item.name ?? item.baseType,
    description: item.description,
    quantity: item.quantity,
    size: item.size,
    material: item.material,
    color: item.color,
    productId: item.productId,
    unitPriceCents: item.unitPriceCents,
    subtotalCents: item.subtotalCents,
  };
}

// toPublicOrder - convertir pedido a public: arma la forma que ve el panel un pedido
export function toPublicOrder(order: OrderEntity): PublicOrder {
  const items = [...(order.items ?? [])]
    .sort((a, b) => a.position - b.position)
    .map(toPublicOrderItem);

  return {
    id: order.id,
    folio: order.folio,
    customer: toPublicCustomer(order.customer),
    channel: order.channel,
    status: order.status,
    expectedDeliveryDate: order.expectedDeliveryDate,
    deliveredAt: order.deliveredAt,
    referenceSource: order.referenceSource,
    paymentType: order.paymentType,
    subtotalCents: order.subTotalCents,
    discountType: order.discountType,
    discountPercent: order.discountPercent,
    discountCents: order.discountCents,
    ivaCents: order.ivaCents,
    totalCents: order.totalCents,
    depositCents: order.depositCents,
    balanceCents: order.balanceCents,
    needsInvoice: order.needsInvoice,
    billingRazonSocial: order.billingRazonSocial,
    billingRfc: order.billingRfc,
    billingRegimenFiscal: order.billingRegimenFiscal,
    billingUsoCfdi: order.billingUsoCfdi,
    createdByUserId: order.createdByUserId,
    items,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

/**
 * Toma el siguiente folio consecutivo del año, de forma segura
 * aunque dos pedidos se creen al mismo tiempo.
 *
 * El número vive en `folio_counters` (una fila por año) y se toma
 * con un incremento atómico: el UPDATE toma el candado de la fila
 * en Postgres, así que si otro pedido está creando uno a la vez,
 * espera su turno. Leer el máximo y sumarle 1 NO sirve: dos
 * pedidos a la vez leerían el mismo máximo y chocarían con el
 * `unique` de `folio`.
 *
 * Debe llamarse con el `manager` de la transacción que crea el
 * pedido: si la orden falla después (stock insuficiente, por
 * ejemplo), todo se revierte incluido el contador, y el folio
 * no se gasta.
 */
// nextFolio = siguiente folio: toma el número consecutivo del año con un incremento atómico y lo formatea como FOL + año + 6 dígitos.
export async function nextFolio(
  manager: EntityManager,
  now: Date = new Date(),
): Promise<string> {
  // year = año en que se crea el pedido, en hora local del servidor.
  // Es el año del folio: en enero, el primer pedido crea la fila del
  // año nuevo y el contador reinicia en 000001.
  const year = now.getFullYear();
  const counters = manager.getRepository(FolioCounterEntity);

  // Paso 1: asegurar que exista la fila del año. Si otro pedido la
  // creó un instante antes, orIgnore hace que el INSERT no haga nada
  // en vez de fallar por llave duplicada.
  await manager
    .createQueryBuilder()
    .insert()
    .into(FolioCounterEntity)
    .values({ year, lastNumber: 0 })
    .orIgnore()
    .execute();

  // Paso 2: incremento atómico. La columna va entre comillas dobles
  // porque en Postgres el nombre es case-sensitive ("lastNumber"):
  // sin comillas se buscaría "lastname" en minúsculas y fallaría.
  await counters
    .createQueryBuilder()
    .update(FolioCounterEntity)
    .set({ lastNumber: () => '"lastNumber" + 1' })
    .where("year = :year", { year })
    .execute();

  // Paso 3: leer el número ya incrementado. Es la misma transacción,
  // así que vemos nuestro propio cambio.
  const counter = await counters.findOneByOrFail({ year });
  return formatFolio(year, counter.lastNumber);
}

// Repositorio de ordenes
function orders() {
  return AppDataSource.getRepository(OrderEntity);
}

function orderItems() {
  return AppDataSource.getRepository(OrderItemEntity);
}

export async function getOrderOr404(id: string): Promise<OrderEntity> {
  const order = await orders().findOne({
    where: { id },
    relations: { customer: true, items: true },
  });

  if (!order) throw new NotFoundError("Pedido no encontrado.");

  return order;
}

// Recalcula subtotal/descuento/IVA/total/saldo de un pedido a partir de sus articulos */
function recomputeTotals(
  order: OrderEntity,
  items: {
    quantity: number;
    unitPriceCents?: number | null;
    subtotalCents?: number | null;
  }[],
  paidCents = 0,
): void {
  const subtotal = items.reduce(
    (total, item) =>
      total +
      (item.subtotalCents ??
        computeItemSubtotal(item.quantity, item.unitPriceCents) ??
        0),
    0,
  );

  const totals = computeOrderTotals({
    subtotalCents: subtotal,
    discountType: order.discountType,
    discountPercent: order.discountPercent,
    discountCents:
      order.discountType === "MONTO_FIJO" ? order.discountCents : undefined,
    needsInvoice: order.needsInvoice,
    depositCents: order.depositCents,
    paidCents,
  });
  order.subTotalCents = totals.subtotalCents;
  order.discountCents = totals.discountCents;
  order.ivaCents = totals.ivaCents;
  order.totalCents = totals.totalCents;
  order.balanceCents = totals.balanceCents;
}

/**
 * Valida las reglas de negocio del DTO antes de crear: facturación y anticipo
 */
// validateCreateBusinessRules = validar reglas de negocio al crear: facturacion completa si se pide factura y anticipo que no supere el total
function validateCreateBusinessRules(
  dto: CreateOrderDto,
  subtotalCents: number,
): void {
  const errors: Record<string, string> = {};
  if (dto.needsInvoice) {
    if (!dto.billingRazonSocial?.trim()) {
      errors.billingRazonSocial =
        "La razón social es obligatoria para facturar.";
    }
    if (!dto.billingRfc?.trim()) {
      errors.billingRfc = "El RFC es obligatorio para facturar.";
    } else if (!RFC_PATTERN.test(dto.billingRfc.trim().toUpperCase())) {
      errors.billingRfc = "El RFC no tiene un formato válido.";
    }
    if (!dto.billingRegimenFiscal?.trim()) {
      errors.billingRegimenFiscal =
        "El régimen fiscal es obligatorio para facturar.";
    }
    if (!dto.billingUsoCfdi?.trim()) {
      errors.billingUsoCfdi = "EL uso de CFDI es obligatorio para facturar.";
    }
  }
  if (
    dto.discountType === "PORCENTAJE" &&
    (dto.discountPercent === undefined || dto.discountPercent === null)
  ) {
    errors.discountPercent = "Indica el porcentaje de descuento.";
  }
  if (
    dto.discountType === "MONTO_FIJO" &&
    (dto.discountCents === undefined || dto.discountCents === null)
  ) {
    errors.discountCents = "Indica el monto fijo de descuento.";
  }
  if (Object.keys(errors).length > 0) {
    throw new ValidationError("Revisa los datos del formulario.", errors);
  }

  // El anticipo no puede superar el total (calculado con descuento + IVA)
  const totals = computeOrderTotals({
    subtotalCents,
    discountType: dto.discountType ?? "SIN_DESCUENTO",
    discountPercent: dto.discountPercent,
    discountCents: dto.discountCents,
    needsInvoice: dto.needsInvoice ?? false,
    depositCents: dto.depositCents ?? 0,
  });

  if ((dto.depositCents ?? 0) > totals.totalCents) {
    throw new ValidationError("Revisa los datos de formulario.", {
      depositCents: `El anticipo no puede ser mayor que el total (${totals.totalCents} centavos)`,
    });
  }
}

/**
 * Resuelve el cliente del pedido por customerId explicito, o por los datos del cliente (telefono manda)
 * lanza 404 si el customerId no existe.
 */
async function resolveOrderCustomer(
  manager: EntityManager,
  dto: CreateOrderDto,
): Promise<CustomerEntity> {
  if (dto.customer) {
    return resolveOrCreateCustomer(manager, dto.customer, dto.customerId);
  }
  const byId = await manager
    .getRepository(CustomerEntity)
    .findOneBy({ id: dto.customerId! });
  if (!byId) throw new NotFoundError("Cliente no encontrado.");
  return byId;
}
/**
 * Valida los productos de los articulos ANTES de crear nada que existan
 * esten activos y tengan stock suficiente. Devuelve el mapa productoId -> producto para reservar despues sin releer.
 * por que antes: si el segundo articulos no tiene stock, el primero no debe quedar reservado ni el pedido creado a medias.
 */
// validateOrderProducts = validar productos del pedido: que existan, estén activos y tengan stock suficiente antes de crear nada.
async function validateOrderProducts(
  manager: EntityManager,
  items: CreateOrderItemDto[],
): Promise<Map<string, ProductEntity>> {
  const productRepo = manager.getRepository(ProductEntity);
  const productsById = new Map<string, ProductEntity>();
  for (const item of items) {
    if (!item.productId) continue;
    const product = await productRepo.findOneBy({ id: item.productId! });
    if (!product)
      throw new NotFoundError(`Producto no encontrado: ${item.productId}`);
    if (!product.isActive) {
      throw new BadRequestError(`El producto ${product.name} está inactivo.`);
    }
    if (product.stock < item.quantity) {
      throw new ValidationError("Revisa los datos del formulario.", {
        items: `No hay suficiento stock de ${product.name} (disponible: ${product.stock}, pedido: ${item.quantity}).`,
      });
    }
    productsById.set(product.id, product);
  }
  return productsById;
}

// Genera un folio único reintentando si choca con uno existente
// generateUniqueFolio - genrar folio único PED-... y reintentamos si ya existe en la base de datos
async function generateUniqueFolio(
  orderRepo: Repository<OrderEntity>,
): Promise<string> {
  let folio = generateFolio();
  for (let tries = 0; tries < 5; tries += 1) {
    const clash = await orderRepo.findOneBy({ folio });
    if (!clash) return folio;
    folio = generateFolio();
  }
  return folio;
}

// Convierte los DTOs de articulos en filas de OrderItemEntity listas para guardar
// buildOrderItemRows = armar filas de articulos: convierte los datos del formulario en filas de OrderItem listas para guardar en bd
function buildOrderItemRows(
  orderId: string,
  items: CreateOrderItemDto[],
): OrderItemEntity[] {
  return items.map((item, index) => {
    const row = new OrderItemEntity();
    row.orderId = orderId;
    row.position = index + 1;
    row.baseType = item.baseType;
    row.name = item.name ?? item.baseType;
    row.description = item.description;
    row.quantity = item.quantity;
    row.size = item.size ?? null;
    row.material = item.material ?? null;
    row.color = item.color ?? null;
    row.productId = item.productId ?? null;
    row.unitPriceCents = item.unitPriceCents ?? null;
    row.subtotalCents = computeItemSubtotal(item.quantity, item.unitPriceCents);
    return row;
  });
}

/**
 * Reserva el stock de los productos usados por el pedido: decrementa
 * Product.stock y registra un StockMovement Reserva por articulo
 */
// reserveProductsForOrder = reservar productos del pedido: descuenta el stock y registra un movimiento RESERVA por artículo
async function reserveProductsForOrder(
  manager: EntityManager,
  order: OrderEntity,
  items: CreateOrderItemDto[],
  productsById: Map<string, ProductEntity>,
  userId: string,
): Promise<void> {
  for (const item of items) {
    const product = productsById.get(item.productId!);
    if (!product) continue;
    await applyStockChange(manager, product, -item.quantity, "RESERVA", {
      reason: `Reserva para pedido ${order.folio}`,
      orderId: order.id,
      createdByUserId: userId,
    });
  }
}

/**
 * Crea cliente (por teléfono, por id ) y pedido + articulos en UNA Transaccion: si algo falla a mita (folio duplicado, stock insuficiente), no se queda nada a medias
 *
 * Estado inicial: siempre PENDIENTE. Los artículos sin precio
 * quedan pendientes de cotizar con `PATCH /:id/quote` (el total
 * es parcial: solo suma los artículos con precio). Si algún
 * artículo lleva `productId`, se valida stock y se RESERVA.
 * Con `paymentType = CREDITO` se crea el `Credit` con sus
 * parcialidades semanales en la misma transacción.
 */
// createOrder - crear pedido, crea cliente, epdido y articulos en una transaccion
export async function createOrder(
  dto: CreateOrderDto,
  createdByUserId: string,
): Promise<PublicOrder & { cashSessionMissing?: boolean }> {
  if (!dto.customerId && !dto.customer) {
    throw new ValidationError("Revisa los datos del formulario.", {
      customer: "Indica el cliente o los datos del cliente.",
    });
  }
  const subtotalCents = dto.items.reduce(
    (total, item) =>
      total + (computeItemSubtotal(item.quantity, item.unitPriceCents) ?? 0),
    0,
  );
  validateCreateBusinessRules(dto, subtotalCents);
  // cashSessionMissing = falta caja: el anticipo era en efectivo pero no
  // había caja abierta, así que no se registró en caja (el pedido sí se creó).
  let cashSessionMissing = false;
  const saved = await AppDataSource.transaction(async (manager) => {
    const orderRepo = manager.getRepository(OrderEntity);
    const itemRepo = manager.getRepository(OrderItemEntity);

    // paso 1: Resolver el cliente (por id, por telefono o crearlo de nuevo)
    const customer = await resolveOrderCustomer(manager, dto);

    // paso 2: validar productos y stock ANTES de crear nada, para no dejar nada a medias
    const productsById = await validateOrderProducts(manager, dto.items);
    // paso 3: genera el folio único del pedido
    // const folio = await generateUniqueFolio(orderRepo);
    const folio = await nextFolio(manager);

    // console.log("productoId", JSON.stringify(productsById));
    // console.log("folio", folio);

    // paso 4: crear el pedido con sus totales ya calculados (subtotal, descuento, IVA, total, saldo)
    const order = orderRepo.create({
      folio,
      customerId: customer.id,
      channel: dto.customer?.channel ?? customer.channel,
      status: "PENDIENTE" as OrderStatus,
      expectedDeliveryDate: dto.expectedDeliveryDate ?? null,
      deliveredAt: null,
      referenceSource: dto.referenceSource ?? "SIN_REFERENCIA",
      paymentType: dto.paymentType ?? "EFECTIVO",
      discountType: dto.discountType ?? "SIN_DESCUENTO",
      discountPercent:
        dto.discountType === "PORCENTAJE"
          ? (dto.discountPercent ?? null)
          : null,
      discountCents:
        dto.discountType == "MONTO_FIJO" ? (dto.discountCents ?? 0) : 0,
      depositCents: dto.depositCents ?? 0,
      needsInvoice: dto.needsInvoice ?? false,
      billingRazonSocial: dto.billingRazonSocial ?? null,
      billingRfc: dto.billingRfc ? dto.billingRfc.trim().toUpperCase() : null,
      billingRegimenFiscal: dto.billingRegimenFiscal ?? null,
      billingUsoCfdi: dto.billingUsoCfdi ?? null,
      createdByUserId: createdByUserId,
    });

    recomputeTotals(order, dto.items);
    const savedOrder = await orderRepo.save(order);

    // Paso 5: guardar los articulos del pedido, en el orden en que se capturam
    await itemRepo.save(buildOrderItemRows(savedOrder.id, dto.items));
    // Paso 6: reservar el stock de los productos usado (si el articulo viene del catalogo).
    await reserveProductsForOrder(
      manager,
      savedOrder,
      dto.items,
      productsById,
      createdByUserId,
    );

    // Paso 7: si el pago es a crédito, crear el crédito con sus parcialidades semanales.
    if (savedOrder.paymentType === "CREDITO") {
      await createCreditForOrder(manager, savedOrder, dto.creditWeeks ?? 4);
    }
    // Paso 8: si hay anticipo en EFECTIVO, el ingreso entra a caja solo,
    // en la misma transacción que el pedido: un pedido nunca queda con un
    // anticipo "perdido". Si no hay caja abierta, el pedido se crea igual
    // y se avisa con el flag (el operador lo registra manual en Caja).
    // Transferencia/depósito NO van a caja: son dinero del banco, no de
    // la gaveta. Sin anticipo no hay nada que registrar. Ojo: en un
    // pedido a CRÉDITO el formulario no pregunta cómo se pagó el anticipo,
    // así que ese anticipo NO se registra solo (podría ser transferencia).
    if (savedOrder.paymentType === "EFECTIVO" && savedOrder.depositCents > 0) {
      const recorded = await recordCashIncomeIfOpen(manager, {
        concept: `Anticipo - pedido ${savedOrder.folio}`,
        amountCents: savedOrder.depositCents,
        paymentMethod: "EFECTIVO",
        orderId: savedOrder.id,
        createdByUserId: createdByUserId,
      });
      cashSessionMissing = !recorded;
    }
    // Paso 9: recargar el pedido con sus relaciones para devolverlo completo al panel
    const reloaded = await orderRepo.findOne({
      where: { id: savedOrder.id },
      relations: { customer: true, items: true },
    });
    if (!reloaded) throw new NotFoundError("Pedido no encontrado.");
    return reloaded;
  });
  return {
    ...toPublicOrder(saved),
    ...(cashSessionMissing ? { cashSessionMissing: true } : {}),
  };
  // return toPublicOrder(saved);
}

/**
 * Lista paginada por affset, con filtros
 */
export async function listOrders(
  query: ListOrdersQueryDto,
): Promise<Page<PublicOrder>> {
  const {
    page,
    limit,
    status,
    channel,
    search,
    customerId,
    sortBy,
    sortOrder,
  } = query;
  const qb = orders()
    .createQueryBuilder("order")
    .leftJoinAndSelect("order.customer", "customer")
    .leftJoinAndSelect("order.items", "item");

  if (status) qb.andWhere("order.status = :status", { status });
  if (channel) qb.andWhere("order.channel = :channel", { channel });
  if (customerId) qb.andWhere("order.customerId = :customerId", { customerId });

  if (search) {
    const term = `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`;
    qb.andWhere(
      "(order.folio ILIKE :term OR customer.name ILIKE :term OR customer.phone ILIKE :term)",
      { term },
    );
  }

  if (sortBy === "name") {
    qb.orderBy(`customer.name`, sortOrder); // .addOrderBy("customer.name", "ASC");
  } else {
    qb.orderBy(`order.${sortBy}`, sortOrder).addOrderBy("order.id", "ASC");
  }
  // qb.orderBy("order.createdAt", "DESC")
  //   .addOrderBy("order.id", "ASC")
  //   .addOrderBy("item.position", "ASC");

  const [all, total] = await qb
    .skip(pageSkip(page, limit))
    .take(limit)
    .getManyAndCount();
  return toPage(all.map(toPublicOrder), total, page, limit);
}

/** Tablero Kanban: pedidos por estado, solo los no terminales (ni ENTREGADO ni CANCELADO). */
// listKanban = listar tablero Kanban: agrupa por estado solo los pedidos no terminales (sin ENTREGADO ni CANCELADO).
export async function listKanban(): Promise<Record<string, PublicOrder[]>> {
  const qb = orders()
    .createQueryBuilder("order")
    .leftJoinAndSelect("order.customer", "customer")
    .leftJoinAndSelect("order.items", "item")
    .where("order.status IN (:...statuses)", { statuses: [...KANBAN_STATUSES] })
    .orderBy("order.createdAt", "ASC")
    .addOrderBy("order.id", "ASC")
    .addOrderBy("item.position", "ASC");
  const all = await qb.getMany();
  const board: Record<string, PublicOrder[]> = {};
  for (const status of KANBAN_STATUSES) board[status] = [];
  for (const order of all) board[order.status]!.push(toPublicOrder(order));
  return board;
}

// getOrderById = obtener pedido por id: devuelve un pedido con su cliente y sus artículos, o 404.
export async function getOrderById(id: string): Promise<PublicOrder> {
  return toPublicOrder(await getOrderOr404(id));
}

/**
 * Historial: como `listOrders`, pero por defecto muestra los
 * ENTREGADOS si no se pasa `status`. `from`/`to` filtran por
 * `deliveredAt` cuando el estado es ENTREGADO y por `createdAt`
 * en los demás casos.
 */
// listOrderHistory = listar historial de pedidos: como listar, pero por defecto muestra los ENTREGADOS y filtra por fecha de entrega.
export async function listOrderHistory(
  query: OrderHistoryQueryDto,
): Promise<Page<PublicOrder>> {
  const status = query.status ?? "ENTREGADO";
  const { page, limit, from, to, customerId, search } = query;
  const dateColumn =
    status === "ENTREGADO" ? "order.deliveredAt" : "order.createdAt";
  const range = dateRangeBounds(from, to);
  const qb = orders()
    .createQueryBuilder("order")
    .leftJoinAndSelect("order.customer", "customer")
    .leftJoinAndSelect("order.items", "item")
    .andWhere("order.status = :status", { status });
  if (customerId) qb.andWhere("order.customerId = :customerId", { customerId });
  if (range.start) qb.andWhere(`${dateColumn} >= :from`, { from: range.start });
  if (range.endExclusive)
    qb.andWhere(`${dateColumn} < :to`, { to: range.endExclusive });
  if (search) {
    const term = `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`;
    qb.andWhere(
      "(order.folio ILIKE :term OR customer.name ILIKE :term OR customer.phone ILIKE :term)",
      { term },
    );
  }
  qb.orderBy(dateColumn, "DESC")
    .addOrderBy("order.id", "ASC")
    .addOrderBy("item.position", "ASC");
  const [all, total] = await qb
    .skip(pageSkip(page, limit))
    .take(limit)
    .getManyAndCount();
  return toPage(all.map(toPublicOrder), total, page, limit);
}

export interface RankingItem {
  key: string;
  productId: string | null;
  name: string;
  totalQuantity: number;
  totalSubtotalCents: number;
  orderCount: number;
}
/**
 * Ranking de artículos más solicitados en un rango de fechas
 * (sobre `createdAt` del pedido). Agrupa por producto (cuando el
 * artículo viene de catálogo) o por nombre/baseType (artículos
 * personalizados desde cero). Excluye pedidos CANCELADO.
 */
// getItemsRanking = obtener ranking de artículos: los más solicitados en un rango de fechas, sin los pedidos cancelados.
// export async function getItemsRanking(
//   query: RankingQueryDto,
// ): Promise<RankingItem[]> {
//   const { from, to, limit } = query;
//   const range = dateRangeBounds(from, to);
//   const qb = orders()
//     .createQueryBuilder("order")
//     .leftJoinAndSelect("order.items", "item")
//     .andWhere("order.status != :cancelled", { cancelled: "CANCELADO" })
//     .andWhere("order.createdAt >= :from", { from: range.start })
//     .andWhere("order.createdAt < :to", { to: range.endExclusive });
//   const found = await qb.getMany();
//   const groups = new Map<string, RankingItem & { orderIds: Set<string> }>();
//   for (const order of found) {
//     for (const item of order.items ?? []) {
//       const key = item.productId ?? `name:${item.name ?? item.baseType}`;
//       const group = groups.get(key) ?? {
//         key,
//         productId: item.productId,
//         name: item.name ?? item.baseType,
//         totalQuantity: 0,
//         totalSubtotalCents: 0,
//         orderCount: 0,
//         orderIds: new Set<string>(),
//       };
//       group.totalQuantity += item.quantity;
//       group.totalSubtotalCents += item.subtotalCents ?? 0;
//       group.orderIds.add(order.id);
//       groups.set(key, group);
//     }
//   }
//   return [...groups.values()]
//     .map(({ orderIds, ...rest }) => ({ ...rest, orderCount: orderIds.size }))
//     .sort(
//       (a, b) =>
//         b.totalQuantity - a.totalQuantity ||
//         b.totalSubtotalCents - a.totalSubtotalCents,
//     )
//     .slice(0, limit);
// }
export async function getItemsRanking(
  query: RankingQueryDto,
): Promise<RankingItem[]> {
  const { from, to, limit, onlyCustom } = query;
  const range = dateRangeBounds(from, to);
  const qb = orders()
    .createQueryBuilder("order")
    .leftJoinAndSelect("order.items", "item")
    .andWhere("order.status != :cancelled", { cancelled: "CANCELADO" })
    .andWhere("order.createdAt >= :from", { from: range.start })
    .andWhere("order.createdAt < :to", { to: range.endExclusive });
  const found = await qb.getMany();
  const groups = new Map<string, RankingItem & { orderIds: Set<string> }>();
  for (const order of found) {
    for (const item of order.items ?? []) {
      const key = item.productId ?? `name:${item.name ?? item.baseType}`;
      const group = groups.get(key) ?? {
        key,
        productId: item.productId,
        name: item.name ?? item.baseType,
        totalQuantity: 0,
        totalSubtotalCents: 0,
        orderCount: 0,
        orderIds: new Set<string>(),
      };
      group.totalQuantity += item.quantity;
      group.totalSubtotalCents += item.subtotalCents ?? 0;
      group.orderIds.add(order.id);
      groups.set(key, group);
    }
  }
  return (
    [...groups.values()]
      .map(({ orderIds, ...rest }) => ({ ...rest, orderCount: orderIds.size }))
      // onlyCustom = solo campo abierto: fuera los artículos de catálogo
      // (los que traen productId). El límite se aplica DESPUÉS del filtro.
      .filter((group) => !onlyCustom || group.productId === null)
      .sort(
        (a, b) =>
          b.totalQuantity - a.totalQuantity ||
          b.totalSubtotalCents - a.totalSubtotalCents,
      )
      .slice(0, limit)
  );
}

export interface OrderReceipt {
  order: PublicOrder;
  receiptText: string;
  whatsappUrl: string | null;
  printableHtml: string;
}

function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * Recibo del pedido: JSON con la orden completa + texto listo
 * para WhatsApp + URL `wa.me` + HTML mínimo imprimible (estilos
 * inline, sin dependencias externas).
 */
// getOrderReceipt = obtener recibo del pedido: texto para WhatsApp, enlace wa.me y HTML imprimible.
export async function getOrderReceipt(id: string): Promise<OrderReceipt> {
  const order = toPublicOrder(await getOrderOr404(id));
  const lines: string[] = [
    `🧾 *Recibo — ${order.folio}*`,
    `Imprenta — Pedido ${order.folio}`,
    ``,
    `Cliente: ${order.customer.name}`,
    order.customer.phone ? `Teléfono: ${order.customer.phone}` : "",
    `Fecha: ${new Date(order.createdAt).toISOString().slice(0, 10)}`,
    order.expectedDeliveryDate
      ? `Entrega prevista: ${order.expectedDeliveryDate}`
      : "",
    `Estado: ${order.status}`,
    ``,
    `*Artículos:*`,
    ...order.items.map(
      (item) =>
        `• ${item.quantity} × ${item.name ?? item.baseType} — ${formatMoney(item.subtotalCents ?? 0)}`,
    ),
    ``,
    `Subtotal: ${formatMoney(order.subtotalCents)}`,
    order.discountCents > 0
      ? `Descuento: -${formatMoney(order.discountCents)}`
      : "",
    order.ivaCents > 0 ? `IVA (16%): ${formatMoney(order.ivaCents)}` : "",
    `Total: ${formatMoney(order.totalCents)}`,
    `Anticipo: ${formatMoney(order.depositCents)}`,
    `Saldo: ${formatMoney(order.balanceCents)}`,
    `Pago: ${order.paymentType}`,
  ].filter((line) => line !== "");
  const receiptText = lines.join("\n");
  const phone = phoneForWhatsApp(order.customer.phone);
  const whatsappUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(receiptText)}`
    : null;
  const itemsHtml = order.items
    .map(
      (item) =>
        `<tr><td style="padding:4px 8px;border-bottom:1px solid #ddd;">${item.quantity} × ${item.name ?? item.baseType}</td><td style="padding:4px 8px;border-bottom:1px solid #ddd;text-align:right;">${formatMoney(item.subtotalCents ?? 0)}</td></tr>`,
    )
    .join("");
  const printableHtml = [
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Recibo ',
    order.folio,
    '</title></head><body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#111;">',
    `<h1 style="font-size:20px;">Recibo — ${order.folio}</h1>`,
    `<p>Cliente: <strong>${order.customer.name}</strong>${order.customer.phone ? ` — ${order.customer.phone}` : ""}<br>`,
    `Fecha: ${new Date(order.createdAt).toISOString().slice(0, 10)}${order.expectedDeliveryDate ? `<br>Entrega prevista: ${order.expectedDeliveryDate}` : ""}<br>`,
    `Estado: ${order.status}</p>`,
    `<table style="width:100%;border-collapse:collapse;">${itemsHtml}</table>`,
    `<p>Subtotal: ${formatMoney(order.subtotalCents)}<br>`,
    order.discountCents > 0
      ? `Descuento: -${formatMoney(order.discountCents)}<br>`
      : "",
    order.ivaCents > 0 ? `IVA (16%): ${formatMoney(order.ivaCents)}<br>` : "",
    `<strong>Total: ${formatMoney(order.totalCents)}</strong><br>`,
    `Anticipo: ${formatMoney(order.depositCents)}<br>`,
    `<strong>Saldo: ${formatMoney(order.balanceCents)}</strong><br>`,
    `Pago: ${order.paymentType}</p>`,
    "</body></html>",
  ].join("");
  return { order, receiptText, whatsappUrl, printableHtml };
}

/**
 * Cotizar: ponerle precio a artículos del pedido.
 *
 * Solo en PENDIENTE: cotizar un pedido ya en producción sería
 * cambiarle el precio por debajo al cliente. Si el artículo no
 * pertenece a ESTE pedido, 404. Después de cotizar se recalculan
 * subtotal, descuento, IVA, total y saldo; el estado sigue
 * PENDIENTE (el avance es por `PATCH /:id/status`).
 */
// quoteOrder = cotizar pedido: pone precio a los artículos de un pedido PENDIENTE y recalcula sus totales.
export async function quoteOrder(
  id: string,
  dto: QuoteOrderDto,
): Promise<PublicOrder> {
  const order = await getOrderOr404(id);
  if (order.status !== "PENDIENTE") {
    throw new BadRequestError(
      "Solo se puede cotizar un pedido en estado PENDIENTE.",
    );
  }
  for (const quote of dto.items) {
    const item = order.items.find(
      (candidate) => candidate.id === quote.orderItemId,
    );
    if (!item)
      throw new NotFoundError("Artículo no encontrado en este pedido.");
    item.unitPriceCents = quote.unitPriceCents;
    item.subtotalCents = computeItemSubtotal(
      item.quantity,
      quote.unitPriceCents,
    );
  }
  await orderItems().save(order.items);
  recomputeTotals(order, order.items);
  if (order.depositCents > order.totalCents) {
    throw new ValidationError("Revisa los datos del formulario.", {
      depositCents: `El anticipo (${order.depositCents} centavos) supera el nuevo total (${order.totalCents} centavos).`,
    });
  }
  await orders().save(order);
  return toPublicOrder(await getOrderOr404(id));
}

/** POST /:id/confirm ya no existe en la v2: el flujo es lineal por PATCH /:id/status. */
// confirmOrderGone = confirmación eliminada: responde 410 porque en la v2 el pedido avanza solo con el cambio de estado.
export function confirmOrderGone(): never {
  throw new AppError(
    "La confirmación por separado ya no existe: el pedido avanza de PENDIENTE a EN_DISENO con PATCH /api/orders/:id/status.",
    410,
    "GONE",
  );
}

/** Restaura el stock reservado por los artículos con producto de un pedido cancelado. */
// restoreReservedStock = restaurar stock reservado: devuelve al inventario lo reservado por un pedido que se cancela.
async function restoreReservedStock(
  order: OrderEntity,
  userId?: string,
): Promise<void> {
  await AppDataSource.transaction(async (manager) => {
    const productRepo = manager.getRepository(ProductEntity);
    for (const item of order.items ?? []) {
      if (!item.productId) continue;
      const product = await productRepo.findOneBy({ id: item.productId });
      if (!product) continue;
      await applyStockChange(manager, product, item.quantity, "LIBERACION", {
        reason: `Liberación por cancelación de pedido ${order.folio}`,
        orderId: order.id,
        createdByUserId: userId ?? null,
      });
    }
  });
}

/**
 * Cambiar el estado aplicando la máquina de transiciones
 * (`ALLOWED_TRANSITIONS` en `orders.types.ts`). Al pasar a
 * ENTREGADO se fija `deliveredAt`; al pasar a CANCELADO se
 * restaura el stock reservado.
 */
// updateOrderStatus = actualizar estado del pedido: avanza según la máquina de estados; al entregar fija la fecha y al cancelar restaura stock.
export async function updateOrderStatus(
  id: string,
  status: OrderStatus,
  deliveredByUserId?: string | null,
  options?: { collectBalance?: boolean },
): Promise<PublicOrder & { cashSessionMissing?: boolean }> {
  let cashSessionMissing = false;
  await AppDataSource.transaction(async (manager) => {
    const order = await manager.getRepository(OrderEntity).findOne({
      where: { id },
      relations: { customer: true, items: true },
    });
    if (!order) throw new NotFoundError("Pedido no encontrado.");
    if (!canTransition(order.status, status)) {
      throw new BadRequestError(
        `No se puede pasar un pedido de ${order.status} a ${status}.`,
      );
    }
    if (status === "ENTREGADO") order.deliveredAt = new Date();
    if (
      status === "ENTREGADO" &&
      options?.collectBalance &&
      order.paymentType === "EFECTIVO" &&
      order.balanceCents > 0
    ) {
      const recorded = await recordCashIncomeIfOpen(manager, {
        concept: `Cobro a entrega - pedido ${order.folio}`,
        amountCents: order.balanceCents,
        paymentMethod: "EFECTIVO",
        orderId: order.id,
        createdByUserId: deliveredByUserId ?? null,
      });
      if (recorded) {
        order.balanceCents = 0;
      } else {
        cashSessionMissing = true;
      }
    }
    // confirmTransfer = confirmarTransferencia: la transferencia del saldo
    // llegó (verificada por el operador en el banco). El saldo queda en 0
    // y la referencia se guarda en la orden; la caja no se toca.
    // if (
    //   status === 'ENTREGADO' &&
    //   options?.confirmTransfer &&
    //   order.paymentType === 'TRANSFERENCIA' &&
    //   order.balanceCents > 0
    // ) {
    //   order.balanceCents = 0;
    //   const reference = options.transferReference?.trim() ?? '';
    //   order.transferReference = reference ? reference : null;
    // }
    order.status = status;
    await manager.getRepository(OrderEntity).save(order);
  });
  if (status === "CANCELADO") {
    // restoreReservedStock corre su propia transacción (como antes).
    const order = await getOrderOr404(id);
    await restoreReservedStock(order);
  }
  const updated = await getOrderOr404(id);
  if (status === "ENTREGADO") {
    try {
      notifyOrderDelivered(
        {
          orderId: updated.id,
          folio: updated.folio,
          customerName: updated.customer.name,
          totalCents: updated.totalCents,
          deliveredAt:
            updated.deliveredAt?.toISOString() ?? new Date().toISOString(),
          deliveredByUserId: deliveredByUserId ?? null,
        },
        deliveredByUserId ?? null,
      );
    } catch {
      // La notificación nunca rompe la entrega: el estado ya quedó guardado.
    }
  }
  return {
    ...toPublicOrder(updated),
    ...(cashSessionMissing ? { cashSessionMissing: true } : {}),
  };
}

/**
 * Editar un pedido: reemplazo COMPLETO de artículos + descuento,
 * notas y fecha de entrega, en UNA transacción.
 *
 * - Solo en PENDIENTE, EN_DISENO, CORTE_IMPRESION o ARMADO.
 * - Piso: el nuevo total no puede ser menor que el anticipo + lo
 *   ya abonado a crédito (422 con el mensaje en pesos).
 * - Stock: por cada producto, se ajusta la reserva por DIFERENCIA
 *   entre la cantidad vieja y la nueva (más = RESERVA, menos =
 *   LIBERACION); los artículos nuevos con producto se reservan y
 *   los eliminados liberan lo suyo. Sin stock suficiente, 422 y no
 *   se guarda nada.
 * - Crédito: si es a crédito, las parcialidades no pagadas se
 *   replanean al nuevo saldo (ver `replanCreditForOrder`).
 * - Cliente, tipo de pago y anticipo NO se tocan (el DTO ni los
 *   recibe: `validateDto` los rechaza con 422 si vienen).
 */
// updateOrder = actualizar pedido: reemplaza los artículos, ajusta el stock por diferencia y replanea el crédito, con el piso de lo ya aportado.
export async function updateOrder(
  id: string,
  dto: UpdateOrderDto,
  userId: string,
): Promise<PublicOrder> {
  const order = await getOrderOr404(id);
  if (!EDITABLE_STATUSES.includes(order.status)) {
    throw new BadRequestError(
      `Solo se puede editar un pedido en PENDIENTE, EN_DISENO, CORTE_IMPRESION o ARMADO (está en ${order.status}).`,
    );
  }
  // Reglas del descuento que vienen con el cambio (si se manda tipo nuevo).
  if (
    dto.discountType === "PORCENTAJE" &&
    (dto.discountPercent === undefined || dto.discountPercent === null)
  ) {
    throw new ValidationError("Revisa los datos del formulario.", {
      discountPercent: "Indica el porcentaje de descuento.",
    });
  }
  if (
    dto.discountType === "MONTO_FIJO" &&
    (dto.discountCents === undefined || dto.discountCents === null)
  ) {
    throw new ValidationError("Revisa los datos del formulario.", {
      discountCents: "Indica el monto fijo de descuento.",
    });
  }

  // Paso previo (sin guardar): calcular el nuevo total con el
  // descuento que quedaría y validar el piso antes de tocar la BD.
  const discountType = dto.discountType ?? order.discountType;
  const discountPercent =
    dto.discountType === "PORCENTAJE"
      ? dto.discountPercent
      : dto.discountType !== undefined
        ? null
        : order.discountPercent;
  const preview = computeOrderTotals({
    subtotalCents: dto.items.reduce(
      (total, item) =>
        total + (computeItemSubtotal(item.quantity, item.unitPriceCents) ?? 0),
      0,
    ),
    discountType,
    discountPercent,
    discountCents:
      discountType === "MONTO_FIJO"
        ? dto.discountType !== undefined
          ? dto.discountCents
          : order.discountCents
        : undefined,
    needsInvoice: order.needsInvoice,
    depositCents: order.depositCents,
  });
  const creditPaidCents = await getCreditPaidCents(
    AppDataSource.manager,
    order.id,
  );
  const alreadyPaidCents = order.depositCents + creditPaidCents;
  if (preview.totalCents < alreadyPaidCents) {
    throw floorError(preview.totalCents, alreadyPaidCents);
  }

  const saved = await AppDataSource.transaction(async (manager) => {
    const orderRepo = manager.getRepository(OrderEntity);
    const itemRepo = manager.getRepository(OrderItemEntity);
    const productRepo = manager.getRepository(ProductEntity);

    // Paso 1: releer el pedido DENTRO de la transacción y revalidar
    // estado y piso, por si cambió entre la lectura previa y ahora.
    const txOrder = await orderRepo.findOne({
      where: { id },
      relations: { customer: true, items: true },
    });
    if (!txOrder) throw new NotFoundError("Pedido no encontrado.");
    if (!EDITABLE_STATUSES.includes(txOrder.status)) {
      throw new BadRequestError(
        `Solo se puede editar un pedido en PENDIENTE, EN_DISENO, CORTE_IMPRESION o ARMADO (está en ${txOrder.status}).`,
      );
    }
    const txCreditPaidCents = await getCreditPaidCents(manager, id);

    // Paso 2: cantidades viejas y nuevas por producto, para ajustar
    // la reserva por DIFERENCIA (no por el total: la vieja ya está
    // descontada del stock, así que solo falta o sobra la diferencia).
    const oldQuantities = new Map<string, number>();
    for (const item of txOrder.items ?? []) {
      if (!item.productId) continue;
      oldQuantities.set(
        item.productId,
        (oldQuantities.get(item.productId) ?? 0) + item.quantity,
      );
    }
    const newQuantities = new Map<string, number>();
    for (const item of dto.items) {
      if (!item.productId) continue;
      newQuantities.set(
        item.productId,
        (newQuantities.get(item.productId) ?? 0) + item.quantity,
      );
    }
    const productsById = new Map<string, ProductEntity>();
    for (const productId of new Set([
      ...oldQuantities.keys(),
      ...newQuantities.keys(),
    ])) {
      const product = await productRepo.findOneBy({ id: productId });
      if (!product)
        throw new NotFoundError(`Producto no encontrado: ${productId}.`);
      if (!product.isActive && (newQuantities.get(productId) ?? 0) > 0) {
        throw new BadRequestError(`El producto ${product.name} está inactivo.`);
      }
      // Solo falta stock cuando la cantidad SUBE: el stock actual ya
      // tiene descontada la reserva vieja.
      const delta =
        (newQuantities.get(productId) ?? 0) -
        (oldQuantities.get(productId) ?? 0);
      if (delta > 0 && product.stock < delta) {
        throw new ValidationError("Revisa los datos del formulario.", {
          items: `No hay suficiente stock de ${product.name} (disponible: ${product.stock}, falta reservar: ${delta}).`,
        });
      }
      productsById.set(productId, product);
    }
    // Paso 3: aplicar las diferencias (RESERVA si sube, LIBERACION si baja).
    for (const productId of new Set([
      ...oldQuantities.keys(),
      ...newQuantities.keys(),
    ])) {
      const delta =
        (newQuantities.get(productId) ?? 0) -
        (oldQuantities.get(productId) ?? 0);
      if (delta === 0) continue;
      const product = productsById.get(productId);
      if (!product) continue;
      await applyStockChange(
        manager,
        product,
        -delta,
        delta > 0 ? "RESERVA" : "LIBERACION",
        {
          reason: `Ajuste de reserva por edición de pedido ${txOrder.folio}`,
          orderId: txOrder.id,
          createdByUserId: userId,
        },
      );
    }

    // Paso 4: reemplazar los artículos por completo (borrar los viejos, insertar los nuevos).
    await itemRepo.delete({ orderId: txOrder.id });
    const rows = buildOrderItemRows(txOrder.id, dto.items);
    await itemRepo.save(rows);
    // La colección en memoria debe apuntar a las filas NUEVAS: si se
    // guarda el pedido con las viejas (ya borradas), TypeORM intenta
    // actualizarlas en cascada y pone su `orderId` en null.
    txOrder.items = rows;

    // Paso 5: descuento, notas y fecha de entrega (solo lo que vino en el DTO).
    if (dto.discountType !== undefined) {
      txOrder.discountType = dto.discountType;
      txOrder.discountPercent =
        dto.discountType === "PORCENTAJE"
          ? (dto.discountPercent ?? null)
          : null;
      txOrder.discountCents =
        dto.discountType === "MONTO_FIJO" ? (dto.discountCents ?? 0) : 0;
    }
    if (dto.notes !== undefined) txOrder.notes = dto.notes;
    if (dto.expectedDeliveryDate !== undefined) {
      txOrder.expectedDeliveryDate = dto.expectedDeliveryDate;
    }

    // Paso 6: recalcular totales con lo ya abonado a crédito y
    // validar el piso otra vez, ya con los números definitivos.
    recomputeTotals(txOrder, rows, txCreditPaidCents);
    const txAlreadyPaidCents = txOrder.depositCents + txCreditPaidCents;
    if (txOrder.totalCents < txAlreadyPaidCents) {
      throw floorError(txOrder.totalCents, txAlreadyPaidCents);
    }
    await orderRepo.save(txOrder);

    // Paso 7: si es a crédito, replanear solo las parcialidades no pagadas.
    if (txOrder.paymentType === "CREDITO") {
      await replanCreditForOrder(manager, txOrder);
    }

    // Paso 8: recargar el pedido con sus relaciones para devolverlo completo.
    const reloaded = await orderRepo.findOne({
      where: { id: txOrder.id },
      relations: { customer: true, items: true },
    });
    if (!reloaded) throw new NotFoundError("Pedido no encontrado.");
    return reloaded;
  });
  return toPublicOrder(saved);
}

// getCreditPaidCents = obtener lo pagado a crédito: lee el `paidCents` del crédito del pedido (0 si no es a crédito).
async function getCreditPaidCents(
  manager: EntityManager,
  orderId: string,
): Promise<number> {
  const credit = await manager
    .getRepository(CreditEntity)
    .findOneBy({ orderId });
  return credit?.paidCents ?? 0;
}

/**
 * Error del piso de lo ya aportado: el nuevo total no puede bajar
 * de `anticipo + abonos a crédito`, porque ese dinero ya entró y no
 * se puede "des-cobrar" con una edición. El mensaje muestra ambas
 * cantidades en pesos para que el taller lo entienda sin convertir.
 */
// floorError = error de piso: 422 cuando el nuevo total queda por debajo de lo ya aportado (anticipo + abonos).
function floorError(
  newTotalCents: number,
  alreadyPaidCents: number,
): ValidationError {
  return new ValidationError("Revisa los datos del formulario.", {
    totalCents: `El nuevo total (${formatMoney(newTotalCents)}) no puede ser menor que lo ya aportado (${formatMoney(alreadyPaidCents)}).`,
  });
}
