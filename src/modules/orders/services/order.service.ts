import type { EntityManager } from "typeorm";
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
  BILLING_FIELDS,
  canTransition,
  KANBAN_STATUSES,
  phoneForWhatsApp,
  RFC_PATTERN,
  type BalancePaymentMethod,
  type BillingField,
  type DepositMethod,
  type OrderItemConfiguration,
  type OrderStatus,
} from "../types/order.types.js";
import {
  computeItemSubtotal,
  computeOrderTotals,
  formatFolio,
} from "./orders.pricing.js";
import { CustomerEntity } from "../../customers/entities/customer.entity.js";
import { ProductVariantEntity } from "../../inventory/entities/product-variant.entity.js";
import { ProductEntity } from "../../inventory/entities/product.entity.js";
import type { CreateOrderItemDto } from "../dtos/create-order-item.dto.js";
import { FolioCounterEntity } from "../entities/folio-counter.entity.js";
import {
  adjustCreditForOrder,
  createCreditForOrder,
} from "../../credits/services/credit.service.js";
import {
  recordCashExpenseIfOpen,
  recordCashIncomeIfOpen,
} from "../../cash/services/cash.service.js";
import {
  applyStockChange,
  applyVariantStockChange,
} from "../../inventory/services/inventory.service.js";
import type { ListOrdersQueryDto } from "../dtos/list-order-query.dto.js";
import { pageSkip, toPage, type Page } from "../../../common/pagination.js";
import {
  notifyOrderDelivered,
  notifyStockShortage,
} from "../../../realtime/notifications.js";
import { AppError } from "../../../errors/AppError.js";
import type { UpdateOrderDto } from "../dtos/update-order.dto.js";
import type { QuoteOrderDto } from "../dtos/quote-order.dto.js";
import { CreditEntity } from "../../credits/entities/credit.entity.js";
import type { RankingQueryDto } from "../dtos/ranking-query.dto.js";
import { dateRangeBounds } from "../../../common/utils/date-range.js";
import type { OrderHistoryQueryDto } from "../dtos/order-history-query.dto.js";
import {
  resolveOrderNotifications,
  syncShortageNotifications,
  type StockNotification,
  type StockShortage,
} from "../../notifications/notifications.service.js";
import { OrderPaymentEntity } from "../entities/order-payment.entity.js";
import type { CreateOrderPaymentDto } from "../dtos/create-order-payment.dto.js";
import { OrderRefundEntity } from "../entities/order-refund.entity.js";
import {
  resolveBankAccountForPayment,
  type ResolvedBankAccount,
} from "../../bank-accounts/bank-accounts.service.js";
import type { CancelOrderDto } from "../dtos/cancel-order.dto.js";
import { CreditPaymentEntity } from "../../credits/entities/credit-payment.entity.js";
import { CreditInstallmentEntity } from "../../credits/entities/credit-installment.entity.js";

/**
 * Forma public de un pedido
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
  // technique: string | null;
  color: string | null;
  notes: string | null;
  supplyId: string | null;
  productId: string | null;
  variantId: string | null;
  configuration: OrderItemConfiguration | null;
  specs: Record<string, string | number> | null;
  unitPriceCents: number | null;
  subtotalCents: number | null;
  reservedQuantity: number;
}

export interface PublicOrder {
  id: string;
  folio: string;
  customer: PublicCustomer;
  channel: string | null;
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
  transferReference: string | null;
  needsInvoice: boolean;
  billingRazonSocial: string | null;
  billingRfc: string | null;
  billingRegimenFiscal: string | null;
  billingUsoCfdi: string | null;
  notes: string | null;
  createdByUserId: string | null;
  items: PublicOrderItem[];
  createdAt: Date;
  updatedAt: Date;
}

// Abono a un pedido sin credito, tal como lo ve el panel
export interface PublicOrderPayment {
  id: string;
  orderId: string;
  amountCents: number;
  method: string;
  bankAccountId: string | null;
  bankAccountLabel: string | null;
  reference: string | null;
  createdByUserId: string;
  createdAt: Date;
}
// Devolucion al cancelar un pedido, tal como la ve en el panel
export interface PublicOrderRefund {
  id: string;
  orderId: string;
  amountCents: number;
  method: string | null;
  bankAccountId: string | null;
  bankAccountLabel: string | null;
  reference: string | null;
  createdByUserId: string;
  createdAt: Date;
}
/**
 * Abono al crédito de un pedido, tal como lo ve el panel en el
 * historial del pedido (`creditPayments` de
 * `GET /api/orders/:id/payments`). Es la misma información del
 * abono en Créditos, sin nota ni usuario: lo que el detalle de la
 * orden necesita para mostrar el historial completo.
 */
export interface PublicOrderCreditPayment {
  id: string;
  amountCents: number;
  method: string;
  bankAccountId: string | null;
  bankAccountLabel: string | null;
  paidAt: Date;
  createdAt: Date;
}
// toPublicOrderPayment = convertir abono a público: arma la forma que ve el panel de un abono a la orden.
export function toPublicOrderPayment(
  payment: OrderPaymentEntity,
): PublicOrderPayment {
  return {
    id: payment.id,
    orderId: payment.orderId,
    amountCents: payment.amountCents,
    method: payment.method,
    bankAccountId: payment.bankAccountId,
    bankAccountLabel: payment.bankAccountLabel,
    reference: payment.reference,
    createdByUserId: payment.createdByUserId,
    createdAt: payment.createdAt,
  };
}
// toPublicOrderCreditPayment = convertir abono a crédito a público: arma la forma que ve el panel de un abono al crédito en el historial del pedido.
export function toPublicOrderCreditPayment(
  payment: CreditPaymentEntity,
): PublicOrderCreditPayment {
  return {
    id: payment.id,
    amountCents: payment.amountCents,
    method: payment.method,
    bankAccountId: payment.bankAccountId ?? null,
    bankAccountLabel: payment.bankAccountLabel ?? null,
    paidAt: payment.paidAt,
    createdAt: payment.createdAt,
  };
}
// toPublicOrderRefund = convertir devolución a pública: arma la forma que ve el panel de una devolución al cancelar.
// toPublicOrderRefund = convertir devolución a pública: arma la forma que ve el panel de una devolución al cancelar.
export function toPublicOrderRefund(
  refund: OrderRefundEntity,
): PublicOrderRefund {
  return {
    id: refund.id,
    orderId: refund.orderId,
    amountCents: refund.amountCents,
    method: refund.method,
    bankAccountId: refund.bankAccountId,
    bankAccountLabel: refund.bankAccountLabel,
    reference: refund.reference,
    createdByUserId: refund.createdByUserId,
    createdAt: refund.createdAt,
  };
}

// toPublicOrderItem - convertir artículo a publico,
export function toPublicOrderItem(item: OrderItemEntity): PublicOrderItem {
  return {
    id: item.id,
    position: item.position,
    baseType: item.baseType,
    name: item.name ?? item.baseType,
    description: item.description,
    quantity: item.quantity,
    reservedQuantity: item.reservedQuantity ?? item.quantity,
    size: item.size,
    material: item.material,
    color: item.color,
    notes: null,
    supplyId: null,
    productId: item.productId,
    variantId: item.variantId,
    configuration: item.configuration ?? null,
    specs: null,
    unitPriceCents: item.unitPriceCents,
    subtotalCents: item.subtotalCents,
  };
}
// toPublicOrder - convertir pedido a publico, arma la forma que ve el panel de un pedido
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
    transferReference: null,
    needsInvoice: order.needsInvoice,
    billingRazonSocial: order.billingRazonSocial,
    billingRfc: order.billingRfc,
    billingRegimenFiscal: order.billingRegimenFiscal,
    billingUsoCfdi: order.billingUsoCfdi,
    notes: order.notes,
    createdByUserId: order.createdByUserId,
    items,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

function orders() {
  return AppDataSource.getRepository(OrderEntity);
}

function orderItems() {
  return AppDataSource.getRepository(OrderItemEntity);
}

// consultar orden por id o enviar error 404
async function getOrderOr404(id: string): Promise<OrderEntity> {
  const order = await orders().findOne({
    where: { id },
    relations: {
      customer: true,
      items: true,
    },
  });

  if (!order) throw new NotFoundError("Pedido no encontrado.");
  return order;
}

/**Recalcula subtotal/descuento/IVA/total/saldo de un pedido a partir de sus articulos
 */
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

// Valida las reglas de negocio del DTO antes de crear: facturación y anticipo
function validateCreateBusinessRules(
  dto: CreateOrderDto,
  subtotalCents: number,
): void {
  const errors: Record<string, string> = {};
  if (dto.needsInvoice) {
    // if (dto.billingRazonSocial?.trim()) {
    //   errors.billingRazonSocial =
    //     "La razon social es obligatoria para facturar.";
    // }
    if (dto.billingRfc) {
      if (dto.billingRfc.trim() !== "" && dto.billingRfc !== undefined) {
        if (!RFC_PATTERN.test(dto.billingRfc.trim().toUpperCase())) {
          errors.billingRfc = "El RFC no tiene un formato válido.";
        }
      }
    }
    // if (!dto.billingRegimenFiscal?.trim()) {
    //   errors.billingRegimenFiscal =
    //     "El régimen fiscal es obligatorio para facturar.";
    // }
    // if (!dto.billingUsoCfdi?.trim()) {
    //   errors.billingUsoCfdi = "El uso de CFDI es obligatorio para facturar.";
    // }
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
    throw new ValidationError("Revisa los datos del formulario.", {
      depositCents: `El anticipo no puede ser mayor que el total (${totals.totalCents} centavos).`,
    });
  }
}

/**
 * Datos fiscales tal como pueden venir de la entidad o de un DTO:
 * cada campo es texto o null (o no viene). Sirve para calcular qué
 * falta sin importar de dónde salgan los datos.
 */
export type BillingData = Partial<
  Record<BillingField, string | null | undefined>
>;

// computeBillingMissingFields = calcular campos fiscales faltantes: si se pide factura, lista los campos billing* vacíos en orden de captura; si no se pide factura o están completos, devuelve [].
export function computeBillingMissingFields(
  needsInvoice: boolean,
  billing: BillingData,
): BillingField[] {
  if (!needsInvoice) return [];
  return BILLING_FIELDS.filter((field) => !billing[field]?.trim());
}

export interface ValidateOrderItem {
  unitPriceCents: number | null;
  configuration: OrderItemConfiguration | null;
  variant: ProductVariantEntity | null;
  reservedQuantity: number; // piezas que se apartan del stock para este articulo
  missingQuantity: number; // Piezas que faltan (quantity - reservedQuantity) 0 si alcanz'o
}

/**
 * Resuelve el cliente del pedido: por `customerId` explícito, o por
 * los datos del cliente (teléfono manda, ver `customers.service`).
 * Lanza 404 si el `customerId` no existe.
 */
// resolveOrderCustomer = resolver cliente del pedido: busca por id, por teléfono o por canal, o crea uno nuevo.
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

export interface ValidatedOrderItem {
  unitPriceCents: number | null;
  configuration: OrderItemConfiguration | null;
  variant: ProductVariantEntity | null;
  reservedQuantity: number;
  missingQuantity: number;
}

/**
 * Lo que `validateOrderProducts` devuelve por artículo, ya validado
 * y con el precio AUTORITATIVO del servidor:
 * - Artículos de catálogo: `unitPriceCents` = base + aumentos de
 *   opciones + extras (el precio del frontend se IGNORA).
 * - Campo abierto: el precio del formulario, tal cual.
 * `configuration` es la foto resuelta (nombres/etiquetas/aumentos),
 * lista para guardarse en `OrderItem.configuration`.
 * Se devuelve por ÍNDICE del artículo en `items` (no por id, que
 * aún no existe al crear): el llamador usa el mismo índice para
 * armar las filas y reservar el stock.
 */
export interface ValidatedOrderProducts {
  productsById: Map<string, ProductEntity>;
  pricedByIndex: Map<number, ValidatedOrderItem>;
  shortages: StockShortage[]; // Faltantes agregados por producto + variante (solo los que faltan)
}

/** Clave de reserva por variante: producto + variante ('' = sin variante). */
function variantStockKey(productId: string, variantId: string | null): string {
  return `${productId}|${variantId ?? ""}`;
}

/**
 * Lo ya reservado por un pedido, por variante y por producto, a
 * partir de sus artículos guardados. Al editar, esa reserva ya
 * está descontada del stock: la validación la suma al stock libre.
 */
// reservedMapsFromItems = reservas actuales de un pedido: cantidades ya reservadas por variante y por producto, desde sus artículos.
function reservedMapsFromItems(items: OrderItemEntity[]): {
  byVariantKey: Map<string, number>;
  byProduct: Map<string, number>;
} {
  const byVariantKey = new Map<string, number>();
  const byProduct = new Map<string, number>();
  for (const item of items ?? []) {
    if (!item.productId) continue;
    const key = variantStockKey(item.productId, item.variantId ?? null);
    /** Lo reservado de verdad (reserva parcial incluida); las filas
     * viejas sin el dato reservaron completo (= quantity)
     */
    const reserved = item.reservedQuantity ?? item.quantity;
    byVariantKey.set(key, (byVariantKey.get(key) ?? 0) + reserved);
    byProduct.set(
      item.productId,
      (byProduct.get(item.productId) ?? 0) + reserved,
    );
  }
  return { byVariantKey, byProduct };
}

/** 422 por campo `items`: un artículo del pedido no pasó la validación de catálogo. */
function orderItemError(message: string): ValidationError {
  return new ValidationError("Revisa los datos del formulario.", {
    items: message,
  });
}

/**
 * Resuelve la configuración de UN artículo de catálogo contra el
 * árbol del producto y devuelve su foto + la suma de aumentos de
 * opciones. Valida: grupo pertenece al producto, opción pertenece
 * al grupo, SINGLE/BOOLEAN con máximo una opción, sin opciones
 * repetidas en MULTIPLE, grupos SINGLE obligatorios presentes y
 * grupos TEXT con su texto (el aumento TEXT solo aplica si hay
 * texto escrito).
 */
// buildConfigurationSnapshot = armar foto de configuración: valida las opciones elegidas contra el catálogo y devuelve sus etiquetas con la suma de aumentos.
function buildConfigurationSnapshot(
  product: ProductEntity,
  item: CreateOrderItemDto,
): { groups: OrderItemConfiguration["groups"]; optionDeltaCents: number } {
  const entries = item.configuration ?? [];
  const groups: OrderItemConfiguration["groups"] = [];
  let optionDeltaCents = 0;
  // Conteo por grupo, para el máximo de una opción en SINGLE/BOOLEAN.
  const entriesByGroup = new Map<string, number>();
  const seenOptions = new Set<string>();
  for (const entry of entries) {
    const group = (product.optionGroups ?? []).find(
      (g) => g.id === entry.groupId,
    );
    if (!group) {
      throw orderItemError(
        `El grupo de opciones no pertenece al producto ${product.name}.`,
      );
    }
    const option = (group.options ?? []).find((o) => o.id === entry.optionId);
    if (!option) {
      throw orderItemError(
        `La opción elegida no pertenece al grupo ${group.name} del producto ${product.name}.`,
      );
    }
    const count = (entriesByGroup.get(group.id) ?? 0) + 1;
    entriesByGroup.set(group.id, count);
    if ((group.type === "SINGLE" || group.type === "BOOLEAN") && count > 1) {
      throw orderItemError(
        `El grupo ${group.name} solo admite una opción (es de tipo ${group.type}).`,
      );
    }
    if (group.type === "MULTIPLE" && seenOptions.has(option.id)) {
      throw orderItemError(
        `La opción ${option.label} está repetida en el grupo ${group.name}.`,
      );
    }
    seenOptions.add(option.id);
    // TEXT: sin texto no hay elección (el aumento solo aplica si el
    // cliente escribió algo); si el grupo es obligatorio, es error.
    if (group.type === "TEXT") {
      const text = entry.text?.trim() ?? "";
      if (!text) {
        if (group.required) {
          throw orderItemError(
            `El grupo ${group.name} es obligatorio: escribe el texto.`,
          );
        }
        continue;
      }
      groups.push({
        groupId: group.id,
        groupName: group.name,
        optionId: option.id,
        label: option.label,
        priceDeltaCents: option.priceDeltaCents,
        text,
      });
      optionDeltaCents += option.priceDeltaCents;
      continue;
    }
    groups.push({
      groupId: group.id,
      groupName: group.name,
      optionId: option.id,
      label: option.label,
      priceDeltaCents: option.priceDeltaCents,
    });
    optionDeltaCents += option.priceDeltaCents;
  }
  // Grupos obligatorios: todos deben tener al menos una opción
  // guardada (en TEXT, solo cuenta si trae texto).
  for (const group of product.optionGroups ?? []) {
    if (!group.required) continue;
    if (!groups.some((g) => g.groupId === group.id)) {
      throw orderItemError(
        `El grupo ${group.name} es obligatorio para el producto ${product.name}.`,
      );
    }
  }
  return { groups, optionDeltaCents };
}

/**
 * Valida los productos de los artículos ANTES de crear nada: que
 * existan, estén activos, la variante pertenezca al producto y la
 * configuración y los extras sean válidos. Además CALCULA el
 * precio autoritativo de cada artículo de catálogo (base +
 * aumentos de opciones + extras) y arma su foto de configuración.
 * Devuelve los productos, por índice de artículo el precio y la
 * foto, y los faltantes agregados (ver `ValidatedOrderProducts`).
 *
 * STOCK: ya NO se rechaza el pedido si falta stock. En su lugar se
 * ASIGNA lo que hay (reserva parcial): cada artículo de catálogo
 * aparta `min(quantity, pool de su variante, pool del producto)` y
 * lo que falta queda como faltante para notificarlo («Faltan N X
 * para el pedido FOL…»). Los pools parten del stock libre actual
 * más lo ya reservado por este pedido (`alreadyReserved`, solo al
 * EDITAR: esa reserva vieja ya está descontada del stock, así que
 * vuelve a estar disponible para la nueva versión del pedido). Al
 * crear, `alreadyReserved` va vacío.
 *
 * ORDEN DE ASIGNACIÓN: los artículos se atienden EN ORDEN DE
 * LLEGADA (el orden en que se capturaron): si dos artículos piden
 * la misma variante y no alcanza para ambos, el primero se queda
 * el stock y el segundo carga con el faltante. Es la regla más
 * fácil de explicar en el taller: el que se capturó primero, se
 * aparta primero.
 */
// validateOrderProducts = validar productos del pedido: que existan, estén activos y su configuración sea válida, con precio autoritativo, foto de configuración y asignación de stock (reserva parcial si falta).
async function validateOrderProducts(
  manager: EntityManager,
  items: CreateOrderItemDto[],
  alreadyReserved: {
    byVariantKey?: Map<string, number>;
    byProduct?: Map<string, number>;
  } = {},
): Promise<ValidatedOrderProducts> {
  const productRepo = manager.getRepository(ProductEntity);
  const productsById = new Map<string, ProductEntity>();
  const pricedByIndex = new Map<number, ValidatedOrderItem>();
  // Pools de stock disponible para asignar: por variante y por
  // producto. Se inicializan la primera vez que aparece cada clave
  // (stock actual + lo ya reservado por este pedido) y se van
  // descontando artículo por artículo, en orden de llegada.
  const variantPools = new Map<string, number>();
  const productPools = new Map<string, number>();
  // Faltantes agregados por producto + variante: dos artículos con
  // la misma clave suman su faltante en un solo aviso.
  const shortagesByKey = new Map<string, StockShortage>();
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    // Campo abierto: sin productId no hay variante, configuración
    // ni extras; el precio es el del formulario, tal cual. No hay
    // stock que apartar: se «reserva» todo y no falta nada.
    if (!item?.productId) {
      if (
        item?.variantId ||
        (item?.configuration?.length ?? 0) > 0 ||
        (item?.extras?.length ?? 0) > 0
      ) {
        throw orderItemError(
          "La variante, la configuración y los extras solo aplican a artículos del catálogo (con productId).",
        );
      }
      pricedByIndex.set(index, {
        unitPriceCents: item?.unitPriceCents ?? null,
        configuration: null,
        variant: null,
        reservedQuantity: item?.quantity!,
        missingQuantity: 0,
      });
      continue;
    }
    // Cargar el producto con su árbol (variantes + grupos con
    // opciones) una sola vez, aunque varios artículos lo usen.
    let product = productsById.get(item.productId);
    if (!product) {
      const found = await productRepo.findOne({
        where: { id: item.productId },
        relations: { variants: true, optionGroups: { options: true } },
      });
      if (!found)
        throw new NotFoundError(`Producto no encontrado: ${item.productId}.`);
      if (!found.isActive) {
        throw new BadRequestError(`El producto ${found.name} está inactivo.`);
      }
      productsById.set(found.id, found);
      product = found;
    }
    // Variante: debe existir y pertenecer a ESTE producto.
    let variant: ProductVariantEntity | null = null;
    if (item.variantId) {
      variant =
        (product.variants ?? []).find(
          (candidate) => candidate.id === item.variantId,
        ) ?? null;
      if (!variant) {
        throw orderItemError(
          `La variante no pertenece al producto ${product.name}.`,
        );
      }
    }
    // Configuración (foto + aumentos) y extras (validados también
    // aquí, por si el servicio se llama sin pasar por el DTO).
    const { groups, optionDeltaCents } = buildConfigurationSnapshot(
      product,
      item,
    );
    const extras: OrderItemConfiguration["extras"] = [];
    let extrasDeltaCents = 0;
    for (const extra of item.extras ?? []) {
      const detail = extra.detail?.trim() ?? "";
      if (
        detail.length < 1 ||
        detail.length > 200 ||
        !Number.isInteger(extra.priceDeltaCents) ||
        extra.priceDeltaCents < 0
      ) {
        throw orderItemError(
          "Cada extra necesita un detalle de 1 a 200 caracteres y un aumento en centavos mayor o igual a 0.",
        );
      }
      extras.push({ detail, priceDeltaCents: extra.priceDeltaCents });
      extrasDeltaCents += extra.priceDeltaCents;
    }
    // Precio autoritativo: base del producto + aumentos. El precio
    // que mandó el frontend se ignora para artículos de catálogo.
    const unitPriceCents =
      product.priceCents + optionDeltaCents + extrasDeltaCents;

    // Asignación de stock (reserva parcial): lo que se aparta es el
    // mínimo entre lo pedido, lo que queda en el pool de la
    // variante (si hay variante) y lo que queda en el pool del
    // producto. Los pools nunca bajan de 0: un stock negativo en BD
    // (dato inconsistente) se trata como «no hay nada».
    const variantKey = variantStockKey(product.id, variant?.id ?? null);
    if (!productPools.has(product.id)) {
      productPools.set(
        product.id,
        Math.max(
          0,
          product.stock + (alreadyReserved.byProduct?.get(product.id) ?? 0),
        ),
      );
    }
    if (variant && !variantPools.has(variantKey)) {
      variantPools.set(
        variantKey,
        Math.max(
          0,
          variant.stock + (alreadyReserved.byVariantKey?.get(variantKey) ?? 0),
        ),
      );
    }
    const productPool = productPools.get(product.id) ?? 0;
    const variantPool = variant
      ? (variantPools.get(variantKey) ?? 0)
      : item.quantity;
    const reservedQuantity = Math.min(item.quantity, variantPool, productPool);
    const missingQuantity = item.quantity - reservedQuantity;
    // Descontar lo apartado de ambos pools: el siguiente artículo
    // (en orden de llegada) solo ve lo que sobre.
    productPools.set(product.id, productPool - reservedQuantity);
    if (variant) variantPools.set(variantKey, variantPool - reservedQuantity);
    if (missingQuantity > 0) {
      // Etiqueta de la variante: los valores de sus atributos en
      // orden de captura, ej. «Blanca · M». Sin variante, null.
      // Se capa a 300 caracteres (el ancho de la columna): un
      // atributo absurdamente largo no debe tumbar la creación del
      // pedido al guardar la notificación.
      const rawVariantLabel = variant
        ? Object.values(variant.attributes).join(" · ")
        : "";
      const variantLabel = rawVariantLabel
        ? rawVariantLabel.length > 300
          ? `${rawVariantLabel.slice(0, 297)}…`
          : rawVariantLabel
        : null;
      const shortage = shortagesByKey.get(variantKey) ?? {
        productId: product.id,
        variantId: variant?.id ?? null,
        productName: product.name,
        variantLabel,
        missingQuantity: 0,
      };
      shortage.missingQuantity += missingQuantity;
      shortagesByKey.set(variantKey, shortage);
    }

    pricedByIndex.set(index, {
      unitPriceCents,
      configuration: {
        variant: variant
          ? { id: variant.id, attributes: variant.attributes }
          : null,
        groups,
        extras,
      },
      variant,
      reservedQuantity,
      missingQuantity,
    });
  }
  return {
    productsById,
    pricedByIndex,
    shortages: [...shortagesByKey.values()],
  };
}

/** Subtotal de los artículos ya validados (con precio autoritativo). */
function pricedSubtotal(
  items: CreateOrderItemDto[],
  pricedByIndex: Map<number, ValidatedOrderItem>,
): number {
  return items.reduce(
    (total, item, index) =>
      total +
      (computeItemSubtotal(
        item.quantity,
        pricedByIndex.get(index)?.unitPriceCents,
      ) ?? 0),
    0,
  );
}
/**
 * Mueve el stock reservado de UN artículo (con o sin variante) en
 * la cantidad indicada, con su movimiento. `stockDelta` lleva el
 * signo del stock: negativo al reservar, positivo al liberar.
 * Si la variante ya no existe en el catálogo (se editó el árbol),
 * solo se mueve el total del producto: la reserva vieja no se
 * puede devolver a una variante borrada.
 */
// applyReservedStockChange = mover stock reservado de un artículo: descuenta o devuelve la variante (o el total del producto si la variante ya no existe).
async function applyReservedStockChange(
  manager: EntityManager,
  productId: string,
  variantId: string | null,
  stockDelta: number,
  type: "RESERVA" | "LIBERACION",
  opts: {
    reason?: string | null;
    orderId?: string | null;
    createdByUserId?: string | null;
  },
): Promise<void> {
  if (variantId) {
    const variant = await manager
      .getRepository(ProductVariantEntity)
      .findOneBy({ id: variantId, productId });
    if (variant) {
      await applyVariantStockChange(
        manager,
        productId,
        variantId,
        stockDelta,
        type,
        opts,
      );
      return;
    }
  }
  const product = await manager
    .getRepository(ProductEntity)
    .findOneBy({ id: productId });
  if (!product) return;
  await applyStockChange(manager, product, stockDelta, type, opts);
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

/** Convierte los DTOs de artículos en filas de `OrderItem` listas para guardar. */
// buildOrderItemRows = armar filas de artículos: convierte los artículos del formulario en filas de OrderItem listas para guardar.
// `pricedByIndex` trae el precio autoritativo y la foto de
// configuración por índice (ver `validateOrderProducts`): sin él,
// los artículos de catálogo guardarían el precio del frontend.
function buildOrderItemRows(
  orderId: string,
  items: CreateOrderItemDto[],
  pricedByIndex: Map<number, ValidatedOrderItem> = new Map(),
): OrderItemEntity[] {
  return items.map((item, index) => {
    const priced = pricedByIndex.get(index);
    const row = new OrderItemEntity();
    row.orderId = orderId;
    row.position = index + 1;
    row.baseType = item.baseType;
    row.name = item.name ?? item.baseType;
    row.description = item.description;
    row.quantity = item.quantity;
    row.reservedQuantity = priced?.reservedQuantity ?? item.quantity;
    row.size = item.size ?? null;
    row.material = item.material ?? null;
    // row.technique = item.technique ?? null;
    row.color = item.color ?? null;
    // row.colors = item.colors ?? null;
    // row.designFileUrl = item.designFileUrl ?? null;
    // row.notes = item.notes ?? null;
    // row.supplyId = item.supplyId ?? null;
    row.productId = item.productId ?? null;
    row.variantId = item.variantId ?? null;
    row.configuration = priced?.configuration ?? null;
    // row.specs = item.specs ?? null;
    // Catálogo: precio autoritativo del servidor; campo abierto: el
    // del formulario (o null si aún no está cotizado).
    row.unitPriceCents = item.productId
      ? (priced?.unitPriceCents ?? item.unitPriceCents ?? null)
      : (item.unitPriceCents ?? null);
    row.subtotalCents = computeItemSubtotal(item.quantity, row.unitPriceCents);
    return row;
  });
}

/**
 * Reserva el stock de los productos usados por el pedido: decrementa
 * el stock y registra un `StockMovement` RESERVA por artículo.
 * Con variante, la reserva baja de LA VARIANTE (y del total del
 * producto); sin variante, del total del producto.
 */
// reserveProductsForOrder = reservar productos del pedido: descuenta el stock (de la variante si la hay) y registra un movimiento RESERVA por artículo.
async function reserveProductsForOrder(
  manager: EntityManager,
  order: OrderEntity,
  items: CreateOrderItemDto[],
  validated: ValidatedOrderProducts,
  userId: string,
): Promise<void> {
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item!.productId) continue;
    const product = validated.productsById.get(item!.productId);
    if (!product) continue;
    const priced = validated.pricedByIndex.get(index);
    const reservedQuantity = priced?.reservedQuantity ?? item?.quantity;
    if (reservedQuantity === 0) continue;

    await applyReservedStockChange(
      manager,
      product.id,
      priced?.variant?.id ?? null,
      -reservedQuantity!,
      "RESERVA",
      {
        reason: `Reserva para pedido ${order.folio}`,
        orderId: order.id,
        createdByUserId: userId,
      },
    );
  }
}

/**
 * Resuelve con qué método se pagó el anticipo (o null = no se
 * registra solo en caja). Reglas (422 con `depositMethod`):
 * - Sin anticipo (0 o ausente): se ignora `depositMethod`.
 * - EFECTIVO: solo EFECTIVO (o nada, que es lo mismo).
 * - TRANSFERENCIA: TRANSFERENCIA o DEPOSITO (por defecto TRANSFERENCIA).
 * - CRÉDITO: cualquiera de los tres si viene; si no viene, no se
 *   registra (retrocompatible: antes el formulario ni lo preguntaba).
 */
// resolveDepositMethod = resolver método del anticipo: valida la combinación con el tipo de pago y devuelve el método con el que se registra en caja, o null si no se registra.
function resolveDepositMethod(dto: CreateOrderDto): DepositMethod | null {
  if ((dto.depositCents ?? 0) <= 0) return null;
  const paymentType = dto.paymentType ?? "EFECTIVO";
  const method = dto.depositMethod;
  if (paymentType === "EFECTIVO") {
    if (method && method !== "EFECTIVO") {
      throw new ValidationError("Revisa los datos del formulario.", {
        depositMethod:
          "El anticipo de un pedido en efectivo debe pagarse en efectivo.",
      });
    }
    return "EFECTIVO";
  }
  if (paymentType === "TRANSFERENCIA") {
    if (method === "EFECTIVO") {
      throw new ValidationError("Revisa los datos del formulario.", {
        depositMethod:
          "El anticipo de un pedido por transferencia no puede ser en efectivo.",
      });
    }
    return method ?? "TRANSFERENCIA";
  }
  // CRÉDITO: si viene método se registra con ese método; si no, no se registra.
  return method ?? null;
}
/**
 * Resuelve la cuenta destino del anticipo a partir del método ya
 * resuelto (`resolveDepositMethod`). Reglas (422 con
 * `depositBankAccountId`, consistentes con los abonos):
 * - Sin anticipo (0 o ausente): `depositBankAccountId` se IGNORA,
 *   igual que hoy se ignora `depositMethod` — no hay dinero que
 *   ubicar en ninguna cuenta y el pedido guarda los tres campos en
 *   null. (Ojo: un UUID mal formado sí es 422 del DTO, venga o no
 *   anticipo; lo que se ignora es una cuenta bien formada.)
 * - Método TRANSFERENCIA o DEPOSITO: cuenta destino OBLIGATORIA,
 *   existente y ACTIVA (vía `resolveBankAccountForPayment`).
 * - Método EFECTIVO: no lleva cuenta; si viene, 422 (también vía
 *   `resolveBankAccountForPayment`).
 * - Sin método (CRÉDITO con anticipo pero sin `depositMethod`): el
 *   anticipo no se registra solo, así que tampoco lleva cuenta; si
 *   viene `depositBankAccountId`, 422 — sin método de banco no hay
 *   cuenta que guardar.
 * Se llama DENTRO de la transacción de `createOrder` como primer
 * paso, antes de resolver el cliente y de guardar el pedido: si la
 * cuenta no vale, no se crea nada (ni cliente, ni folio, ni pedido)
 * y la transacción revierte.
 */
// resolveDepositBankAccount = resolver cuenta destino del anticipo: valida la coherencia método + cuenta y devuelve id + etiqueta foto listos para guardar en el pedido y en su movimiento de caja.
async function resolveDepositBankAccount(
  manager: EntityManager,
  dto: CreateOrderDto,
  depositMethod: DepositMethod | null,
): Promise<ResolvedBankAccount> {
  // Sin anticipo no hay cuenta que resolver: se ignora el campo.
  if ((dto.depositCents ?? 0) <= 0) {
    return { bankAccountId: null, bankAccountLabel: null };
  }
  // Anticipo sin método (solo CRÉDITO): no se registra solo en caja
  // y una cuenta sin método de banco no tiene sentido.
  if (!depositMethod) {
    if (dto.depositBankAccountId) {
      throw new ValidationError("Revisa los datos del formulario.", {
        depositBankAccountId:
          "Sin método de anticipo no se puede indicar una cuenta destino; indica si el anticipo fue por transferencia o depósito.",
      });
    }
    return { bankAccountId: null, bankAccountLabel: null };
  }
  try {
    // La misma coherencia de los abonos: banco exige cuenta activa,
    // efectivo la prohíbe. Devuelve id + etiqueta foto.
    return await resolveBankAccountForPayment(
      manager,
      depositMethod,
      dto.depositBankAccountId,
    );
  } catch (error) {
    // `resolveBankAccountForPayment` nombra el campo `bankAccountId`
    // (así se llama en abonos, devoluciones y pagos de crédito); al
    // crear el pedido el campo se llama `depositBankAccountId`, así
    // que el error se remapea para que el panel lo pinte en el
    // selector de cuenta del anticipo y no en un campo inexistente.
    if (error instanceof ValidationError && error.details?.bankAccountId) {
      throw new ValidationError(error.message, {
        depositBankAccountId: error.details.bankAccountId,
      });
    }
    throw error;
  }
}

/**
 * Crea cliente (por teléfono, por id o por canal+externalId) y
 * pedido + artículos en UNA transacción: si algo falla a mitad
 * (folio duplicado, stock insuficiente), no queda nada a medias.
 *
 * Estado inicial: siempre PENDIENTE. Los artículos sin precio
 * quedan pendientes de cotizar con `PATCH /:id/quote` (el total
 * es parcial: solo suma los artículos con precio). Si algún
 * artículo lleva `productId`, se valida stock y se RESERVA.
 * Con `paymentType = CREDITO` se crea el `Credit` con sus
 * parcialidades semanales en la misma transacción.
 * Si hay anticipo, el ingreso entra a caja en la misma transacción
 * con el método con el que se pagó (`depositMethod`, ver
 * `resolveDepositMethod`): efectivo, transferencia o depósito. Si
 * no hay caja abierta, el pedido se crea igual y la respuesta avisa
 * con `cashSessionMissing`. Sin anticipo no hay nada que registrar,
 * y en un pedido a CRÉDITO sin método el anticipo tampoco se
 * registra solo (retrocompatible).
 */
// createOrder = crear pedido: crea cliente, pedido y artículos en una transacción, reserva stock, crea el crédito si es a crédito y registra el anticipo en caja con su método.
export async function createOrder(
  dto: CreateOrderDto,
  createdByUserId: string,
): Promise<
  PublicOrder & {
    cashSessionMissing?: boolean;
    stockShortages?: StockShortage[];
  }
> {
  if (!dto.customerId && !dto.customer) {
    throw new ValidationError("Revisa los datos del formulario.", {
      customer: "Indica el cliente (customerId o datos del cliente).",
    });
  }
  // El método del anticipo se resuelve antes de tocar la BD: una
  // combinación inválida es 422 y no crea nada.
  const depositMethod = resolveDepositMethod(dto);

  // cashSessionMissing = falta caja: había anticipo para registrar
  // en caja pero no había caja abierta (el pedido sí se creó).
  let cashSessionMissing = false;
  // stockShortages = faltantes de stock del pedido (para la
  // respuesta) y createdNotifications = notificaciones recién
  // creadas dentro de la transacción (para emitirlas por socket
  // DESPUÉS de que la transacción confirme).
  let stockShortages: StockShortage[] = [];
  let createdNotifications: StockNotification[] = [];
  const saved = await AppDataSource.transaction(async (manager) => {
    const orderRepo = manager.getRepository(OrderEntity);
    const itemRepo = manager.getRepository(OrderItemEntity);
    // Paso 0: resolver la cuenta destino del anticipo ANTES de crear
    // nada: anticipo de banco exige cuenta activa, el efectivo la prohibe
    // y en credito sin metodo de pago tampoco va 422 con depositBankAccountId. Si falla, no queda ni cliente ni
    // pedido a medias. Es la misma familia de validación que el método del anticipo (que se resuleve antes de la transacción)
    // por eso va primero y no despues de las reglas de negocio
    const depositBankAccount = await resolveDepositBankAccount(
      manager,
      dto,
      depositMethod,
    );

    // Paso 1: resolver el cliente (por id, por teléfono o crearlo nuevo).
    const customer = await resolveOrderCustomer(manager, dto);
    // Paso 2: validar productos ANTES de crear nada, para no dejar nada a medias.
    // Aquí también se calcula el precio autoritativo de cada artículo
    // de catálogo (base + aumentos) y se ASIGNA el stock que haya
    // (reserva parcial si falta): el subtotal y el total salen del
    // precio autoritativo, no del que mandó el frontend.
    const validated = await validateOrderProducts(manager, dto.items);
    const subtotalCents = pricedSubtotal(dto.items, validated.pricedByIndex);
    validateCreateBusinessRules(dto, subtotalCents);
    // Paso 3: tomar el folio consecutivo del año (reinicia cada año).
    const folio = await nextFolio(manager);

    // Paso 4: crear el pedido con sus totales ya calculados (subtotal, descuento, IVA, total, saldo).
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
        dto.discountType === "MONTO_FIJO" ? (dto.discountCents ?? 0) : 0,
      depositCents: dto.depositCents ?? 0,
      depositMethod,
      depositBankAccountId: depositBankAccount.bankAccountId,
      depositBankAccountLabel: depositBankAccount.bankAccountLabel,
      needsInvoice: dto.needsInvoice ?? false,
      billingRazonSocial: dto.billingRazonSocial ?? null,
      billingRfc: dto.billingRfc ? dto.billingRfc.trim().toUpperCase() : null,
      billingRegimenFiscal: dto.billingRegimenFiscal ?? null,
      billingUsoCfdi: dto.billingUsoCfdi ?? null,
      createdByUserId,
    });
    recomputeTotals(
      order,
      dto.items.map((item, index) => ({
        quantity: item.quantity,
        unitPriceCents:
          validated.pricedByIndex.get(index)?.unitPriceCents ?? null,
        subtotalCents: computeItemSubtotal(
          item.quantity,
          validated.pricedByIndex.get(index)?.unitPriceCents,
        ),
      })),
    );
    const savedOrder = await orderRepo.save(order);

    // Paso 5: guardar los artículos del pedido, en el orden en que se capturaron.
    await itemRepo.save(
      buildOrderItemRows(savedOrder.id, dto.items, validated.pricedByIndex),
    );
    // Paso 6: reservar el stock asignado de los productos usados
    // (si el artículo viene de catálogo; parcial si faltó stock).
    await reserveProductsForOrder(
      manager,
      savedOrder,
      dto.items,
      validated,
      createdByUserId,
    );

    // Paso 6b: sincronizar las notificaciones de faltante DENTRO de
    // la misma transacción (ya hay folio para el mensaje): pedido,
    // artículos, stock y avisos quedan guardados juntos o no queda
    // nada. La emisión por socket va después de la transacción.
    stockShortages = validated.shortages;
    createdNotifications = await syncShortageNotifications(
      manager,
      savedOrder,
      validated.shortages,
    );

    // Paso 7: si el pago es a crédito, crear el crédito con sus parcialidades semanales.
    if (savedOrder.paymentType === "CREDITO") {
      await createCreditForOrder(manager, savedOrder, dto.creditWeeks ?? 4);
    }

    // Paso 8: si hay anticipo con método resuelto, el ingreso entra
    // a caja en la misma transacción que el pedido: un pedido nunca
    // queda con un anticipo "perdido". Se registra con SU método
    // (EFECTIVO, TRANSFERENCIA o DEPOSITO) para que la caja y el
    // dashboard distingan el dinero de la gaveta del del banco. Si
    // no hay caja abierta, el pedido se crea igual y se avisa con el
    // flag (el operador lo registra manual en Caja). Sin anticipo no
    // hay nada que registrar; en CRÉDITO sin método, tampoco.
    if (depositMethod && savedOrder.depositCents > 0) {
      const recorded = await recordCashIncomeIfOpen(manager, {
        concept: `Anticipo — pedido ${savedOrder.folio}`,
        amountCents: savedOrder.depositCents,
        paymentMethod: depositMethod,
        orderId: savedOrder.id,
        bankAccountId: savedOrder.depositBankAccountId,
        bankAccountLabel: savedOrder.depositBankAccountLabel,
        createdByUserId,
      });
      cashSessionMissing = !recorded;
    }

    // Paso 9: recargar el pedido con sus relaciones para devolverlo completo al panel.
    const reloaded = await orderRepo.findOne({
      where: { id: savedOrder.id },
      relations: { customer: true, items: true },
    });
    if (!reloaded) throw new NotFoundError("Pedido no encontrado.");
    return reloaded;
  });
  // Avisar por socket solo las notificaciones recién creadas, ya
  // con la transacción confirmada (sin excluir a quien creó el
  // pedido). Sin io iniciado no hace nada y nunca lanza.
  notifyStockShortage(createdNotifications);
  return {
    ...toPublicOrder(saved),
    ...(cashSessionMissing ? { cashSessionMissing: true } : {}),
    ...(stockShortages.length > 0 ? { stockShortages } : {}),
  };
}

/**
 * Lista paginada por offset, con filtros.
 * Orden: 1º filtros, 2º orden, 3º paginación. `getManyAndCount`
 * cuenta el total CON los filtros aplicados.
 */
// listOrders = listar pedidos: lista paginada con filtros por estado, canal, cliente y búsqueda.
// export async function listOrders(
//   query: ListOrdersQueryDto,
// ): Promise<Page<PublicOrder>> {
//   const { page, limit, status, channel, search, customerId } = query;
//   const qb = orders()
//     .createQueryBuilder("order")
//     .leftJoinAndSelect("order.customer", "customer")
//     .leftJoinAndSelect("order.items", "item");

//   if (status) qb.andWhere("order.status = :status", { status });
//   if (channel) qb.andWhere("order.channel = :channel", { channel });
//   if (customerId) qb.andWhere("order.customerId = :customerId", { customerId });
//   if (search) {
//     const term = `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`;
//     qb.andWhere(
//       "(order.folio ILIKE :term OR customer.name ILIKE :term OR customer.phone ILIKE :term)",
//       { term },
//     );
//   }

//   qb.orderBy("order.createdAt", "DESC")
//     .addOrderBy("order.id", "ASC")
//     .addOrderBy("item.position", "ASC");

//   const [all, total] = await qb
//     .skip(pageSkip(page, limit))
//     .take(limit)
//     .getManyAndCount();
//   return toPage(all.map(toPublicOrder), total, page, limit);
// }
export async function listOrders(
  query: ListOrdersQueryDto,
): Promise<Page<PublicOrder>> {
  const { page, limit, status, channel, search, customerId } = query;

  // Paso 1: ids de la página + total, SIN join de artículos, para
  // que el límite cuente órdenes y no filas del JOIN.
  const idsQb = orders()
    .createQueryBuilder("order")
    .leftJoin("order.customer", "customer")
    .select("order.id", "id");

  if (status) idsQb.andWhere("order.status = :status", { status });
  if (channel) idsQb.andWhere("order.channel = :channel", { channel });
  if (customerId)
    idsQb.andWhere("order.customerId = :customerId", { customerId });
  if (search) {
    const term = `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`;
    idsQb.andWhere(
      "(order.folio ILIKE :term OR customer.name ILIKE :term OR customer.phone ILIKE :term)",
      { term },
    );
  }

  const total = await idsQb.getCount();
  const idRows = await idsQb
    .orderBy("order.createdAt", "DESC")
    .addOrderBy("order.id", "ASC")
    .offset(pageSkip(page, limit))
    .limit(limit)
    .getRawMany<{ id: string }>();
  const ids = idRows.map((row) => row.id);
  if (ids.length === 0) return toPage([], total, page, limit);

  // Paso 2: las órdenes de la página con cliente y artículos,
  // reordenadas como salieron en el paso 1.
  const found = await orders()
    .createQueryBuilder("order")
    .leftJoinAndSelect("order.customer", "customer")
    .leftJoinAndSelect("order.items", "item")
    .where("order.id IN (:...ids)", { ids })
    .orderBy("item.position", "ASC")
    .getMany();
  const byId = new Map(found.map((order) => [order.id, order]));
  const pageOrders = ids
    .map((id) => byId.get(id))
    .filter((order): order is OrderEntity => !!order);

  return toPage(pageOrders.map(toPublicOrder), total, page, limit);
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

//--------------------------------------------------------------------------------------------------------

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
 * Detalle de la configuración de un artículo para el recibo:
 * variante, opciones elegidas y extras, con sus aumentos. Sale
 * igual en el texto de WhatsApp y en el HTML imprimible.
 */
// configurationDetailLines = líneas de detalle de configuración: variante, opciones y extras de un artículo, listas para el recibo.
function configurationDetailLines(item: PublicOrderItem): string[] {
  const lines: string[] = [];
  const cfg = item.configuration;
  if (!cfg) return lines;
  if (cfg.variant) {
    const attributes = Object.entries(cfg.variant.attributes)
      .map(([key, value]) => `${key} ${value}`)
      .join(", ");
    lines.push(`Variante: ${attributes}`);
  }
  for (const group of cfg.groups) {
    const extra = group.text ? ` ("${group.text}")` : "";
    const delta =
      group.priceDeltaCents > 0
        ? ` (+${formatMoney(group.priceDeltaCents)})`
        : "";
    lines.push(`${group.groupName}: ${group.label}${extra}${delta}`);
  }
  for (const extra of cfg.extras) {
    lines.push(
      `Extra: ${extra.detail} (+${formatMoney(extra.priceDeltaCents)})`,
    );
  }
  return lines;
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
    ...order.items.flatMap((item) => [
      `• ${item.quantity} × ${item.name ?? item.baseType} — ${formatMoney(item.subtotalCents ?? 0)}`,
      ...configurationDetailLines(item).map((line) => `  ${line}`),
    ]),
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
    .map((item) => {
      const details = configurationDetailLines(item)
        .map((line) => `<div style="font-size:12px;color:#555;">${line}</div>`)
        .join("");
      return `<tr><td style="padding:4px 8px;border-bottom:1px solid #ddd;">${item.quantity} × ${item.name ?? item.baseType}${details}</td><td style="padding:4px 8px;border-bottom:1px solid #ddd;text-align:right;">${formatMoney(item.subtotalCents ?? 0)}</td></tr>`;
    })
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

/** Estados en los que un pedido todavía se puede editar (artículos y precios). */
// EDITABLE_STATUSES = estados editables: hasta ARMADO el pedido se puede corregir; LISTO_PARA_ENTREGA ya no, y los terminales tampoco.
const EDITABLE_STATUSES: readonly OrderStatus[] = [
  "PENDIENTE",
  "EN_DISENO",
  "CORTE_IMPRESION",
  "ARMADO",
] as const;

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

// getOrderPaymentsPaidCents - obtener lo abonado a la ordem: suma de los abonos (OrderPayment) de un pedido sin credito.
async function getOrderPaymentsPaidCents(
  manager: EntityManager,
  orderId: string,
): Promise<number> {
  const payments = await manager
    .getRepository(OrderPaymentEntity)
    .find({ where: { orderId } });
  return payments.reduce((total, payment) => total + payment.amountCents, 0);
}

/**
 * Lo ya pagado de un pedido, para el piso de edición y el tope de la
 * devolución al cancelar: anticipo + abonos a la orden + abonos a
 * crédito. En la práctica un pedido solo tiene una de las dos clases
 * de abono (sin crédito abona a la orden; a crédito abona a las
 * parcialidades), pero sumar ambas es correcto en cualquier caso.
 */
// getTotalPaidCents = obtener total pagado: anticipo más abonos a la orden más abonos a crédito.
async function getTotalPaidCents(
  manager: EntityManager,
  order: OrderEntity,
): Promise<number> {
  const [orderPaymentsCents, creditPaidCents] = await Promise.all([
    getOrderPaymentsPaidCents(manager, order.id),
    getCreditPaidCents(manager, order.id),
  ]);
  return order.depositCents + orderPaymentsCents + creditPaidCents;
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

/**
 * Elimina el crédito de un pedido cancelado, dentro de la
 * transacción de la cancelación: un pedido cancelado ya no debe
 * aparecer en Créditos, ni en el corte, ni contar en el dashboard.
 * Se borran primero los hijos (abonos e installments legado) y al
 * final la fila del crédito. Las FK de ambas tablas ya son
 * `onDelete: 'CASCADE'`, pero el borrado explícito no depende de
 * cómo haya quedado la FK en una BD real creada antes: funciona
 * igual con cascada o sin ella. Los movimientos de caja de esos
 * abonos NO se tocan: son el historial de la caja (su
 * `creditPaymentId` es una referencia sin FK) y el dinero sí entró.
 * Sin crédito (pedido sin crédito) no hace nada.
 *
 * OJO: llamarla DESPUÉS de calcular lo ya pagado
 * (`getTotalPaidCents`), porque ese total lee `paidCents` del
 * crédito para el tope de la devolución al cancelar.
 */
// deleteCreditForOrder = eliminar crédito del pedido: borra abonos, parcialidades legado y la fila del crédito de un pedido cancelado, en la misma transacción.
async function deleteCreditForOrder(
  manager: EntityManager,
  orderId: string,
): Promise<void> {
  const credit = await manager
    .getRepository(CreditEntity)
    .findOneBy({ orderId });
  if (!credit) return;
  await manager
    .getRepository(CreditPaymentEntity)
    .delete({ creditId: credit.id });
  await manager
    .getRepository(CreditInstallmentEntity)
    .delete({ creditId: credit.id });
  await manager.getRepository(CreditEntity).delete({ id: credit.id });
}

/**
 * Cotizar: ponerle precio a artículos del pedido.
 *
 * Solo en PENDIENTE: cotizar un pedido ya en producción sería
 * cambiarle el precio por debajo al cliente. Si el artículo no
 * pertenece a ESTE pedido, 404. Después de cotizar se recalculan
 * subtotal, descuento, IVA, total y saldo; el estado sigue
 * PENDIENTE (el avance es por `PATCH /:id/status`).
 *
 * El piso también vale aquí: el nuevo total no puede quedar por
 * debajo del anticipo + lo ya abonado a crédito. Se valida ANTES
 * de guardar nada, para que una cotización rechazada no deje los
 * precios de los artículos cambiados a medias.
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
    // Artículo de catálogo: el precio es autoritativo (base +
    // aumentos de su configuración guardada) y el precio cotizado
    // a mano se ignora, igual que al crear/editar. Si el producto
    // ya no existe, se respeta el precio cotizado.
    if (item.productId) {
      const product = await AppDataSource.manager
        .getRepository(ProductEntity)
        .findOne({
          where: { id: item.productId },
          relations: { variants: true, optionGroups: { options: true } },
        });
      if (product) {
        const deltaCents =
          (item.configuration?.groups ?? []).reduce(
            (sum, g) => sum + g.priceDeltaCents,
            0,
          ) +
          (item.configuration?.extras ?? []).reduce(
            (sum, e) => sum + e.priceDeltaCents,
            0,
          );
        item.unitPriceCents = product.priceCents + deltaCents;
      } else {
        item.unitPriceCents = quote.unitPriceCents;
      }
    } else {
      item.unitPriceCents = quote.unitPriceCents;
    }
    item.subtotalCents = computeItemSubtotal(
      item.quantity,
      item.unitPriceCents,
    );
  }
  // El saldo se recalcula con lo ya abonado (a la orden o a
  // crédito): sin eso, el saldo quedaría inflado tras un abono.
  const paidCents =
    (await getOrderPaymentsPaidCents(AppDataSource.manager, order.id)) +
    (await getCreditPaidCents(AppDataSource.manager, order.id));
  recomputeTotals(order, order.items, paidCents);
  const alreadyPaidCents = order.depositCents + paidCents;
  if (order.totalCents < alreadyPaidCents) {
    throw floorError(order.totalCents, alreadyPaidCents);
  }
  await orderItems().save(order.items);
  await orders().save(order);
  // Cotizar también cambia el total: el crédito sigue al nuevo
  // monto, con el mismo vencimiento de siempre.
  if (order.paymentType === "CREDITO") {
    await adjustCreditForOrder(AppDataSource.manager, order);
  }
  return toPublicOrder(await getOrderOr404(id));
}

/**
 * Editar un pedido: reemplazo COMPLETO de artículos + descuento,
 * notas y fecha de entrega, en UNA transacción.
 *
 * - Solo en PENDIENTE, EN_DISENO, CORTE_IMPRESION o ARMADO.
 * - Piso: el nuevo total no puede ser menor que el anticipo + lo
 *   ya abonado a crédito (422 con el mensaje en pesos).
 * - Stock: por cada variante (o producto sin variante), se ajusta
 *   la reserva por DIFERENCIA entre la cantidad vieja y la nueva
 *   (más = RESERVA, menos = LIBERACION); los artículos nuevos con
 *   producto se reservan y los eliminados liberan lo suyo. Sin
 *   stock suficiente, 422 y no se guarda nada.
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
): Promise<PublicOrder & { stockShortages?: StockShortage[] }> {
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
  // Formato fiscal de lo que SÍ viene (defensa del servicio; el DTO
  // ya lo validó). Incompleto no bloquea: solo formato inválido.
  validateBillingFormats(dto);

  // Paso previo (sin guardar): validar los artículos nuevos (con
  // precio autoritativo y asignación de stock, contando la reserva
  // vieja como disponible) y calcular el nuevo total con el
  // descuento que quedaría, para validar el piso antes de tocar la BD.
  const pricedPreview = await validateOrderProducts(
    AppDataSource.manager,
    dto.items,
    reservedMapsFromItems(order.items),
  );
  const discountType = dto.discountType ?? order.discountType;
  const discountPercent =
    dto.discountType === "PORCENTAJE"
      ? dto.discountPercent
      : dto.discountType !== undefined
        ? null
        : order.discountPercent;
  const preview = computeOrderTotals({
    subtotalCents: pricedSubtotal(dto.items, pricedPreview.pricedByIndex),
    discountType,
    discountPercent,
    discountCents:
      discountType === "MONTO_FIJO"
        ? dto.discountType !== undefined
          ? dto.discountCents
          : order.discountCents
        : undefined,
    needsInvoice: dto.needsInvoice ?? order.needsInvoice,
    depositCents: order.depositCents,
  });
  const paidCents =
    (await getOrderPaymentsPaidCents(AppDataSource.manager, order.id)) +
    (await getCreditPaidCents(AppDataSource.manager, order.id));
  const alreadyPaidCents = order.depositCents + paidCents;
  if (preview.totalCents < alreadyPaidCents) {
    throw floorError(preview.totalCents, alreadyPaidCents);
  }

  // stockShortages = faltantes de la nueva versión (para la
  // respuesta) y createdNotifications = avisos recién creados en la
  // transacción (para emitirlos por socket al confirmar).
  let stockShortages: StockShortage[] = [];
  let createdNotifications: StockNotification[] = [];
  const saved = await AppDataSource.transaction(async (manager) => {
    const orderRepo = manager.getRepository(OrderEntity);
    const itemRepo = manager.getRepository(OrderItemEntity);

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
    const txPaidCents =
      (await getOrderPaymentsPaidCents(manager, id)) +
      (await getCreditPaidCents(manager, id));

    // Paso 2: revalidar DENTRO de la transacción (precio
    // autoritativo + asignación de stock con la reserva vieja como
    // disponible) y ajustar la reserva por DIFERENCIA de lo
    // RESERVADO por variante: más reservado = RESERVA de la
    // variante, menos = LIBERACION; quitar el artículo libera lo
    // suyo y cambiar de variante mueve la reserva de una variante a
    // la otra. Si falta stock, lo reservado nuevo es parcial y la
    // diferencia refleja solo lo que sí se apartó.
    const txValidated = await validateOrderProducts(
      manager,
      dto.items,
      reservedMapsFromItems(txOrder.items),
    );
    const oldByKey = new Map<
      string,
      { productId: string; variantId: string | null; reservedQuantity: number }
    >();
    for (const item of txOrder.items ?? []) {
      if (!item.productId) continue;
      const key = variantStockKey(item.productId, item.variantId ?? null);
      const entry = oldByKey.get(key) ?? {
        productId: item.productId,
        variantId: item.variantId ?? null,
        reservedQuantity: 0,
      };
      // Lo reservado de verdad; filas viejas sin el dato = completo.
      entry.reservedQuantity += item.reservedQuantity ?? item.quantity;
      oldByKey.set(key, entry);
    }
    const newByKey = new Map<
      string,
      { productId: string; variantId: string | null; reservedQuantity: number }
    >();
    for (let index = 0; index < dto.items.length; index += 1) {
      const item = dto.items[index];
      if (!item?.productId) continue;
      const key = variantStockKey(item.productId, item.variantId ?? null);
      const entry = newByKey.get(key) ?? {
        productId: item.productId,
        variantId: item.variantId ?? null,
        reservedQuantity: 0,
      };
      entry.reservedQuantity +=
        txValidated.pricedByIndex.get(index)?.reservedQuantity ?? item.quantity;
      newByKey.set(key, entry);
    }
    for (const key of new Set([...oldByKey.keys(), ...newByKey.keys()])) {
      const delta =
        (newByKey.get(key)?.reservedQuantity ?? 0) -
        (oldByKey.get(key)?.reservedQuantity ?? 0);
      if (delta === 0) continue;
      const entry = newByKey.get(key) ?? oldByKey.get(key)!;
      await applyReservedStockChange(
        manager,
        entry.productId,
        entry.variantId,
        -delta,
        delta > 0 ? "RESERVA" : "LIBERACION",
        {
          reason: `Ajuste de reserva por edición de pedido ${txOrder.folio}`,
          orderId: txOrder.id,
          createdByUserId: userId,
        },
      );
    }

    // Paso 3: reemplazar los artículos por completo (borrar los viejos, insertar los nuevos).
    await itemRepo.delete({ orderId: txOrder.id });
    const rows = buildOrderItemRows(
      txOrder.id,
      dto.items,
      txValidated.pricedByIndex,
    );
    await itemRepo.save(rows);
    // La colección en memoria debe apuntar a las filas NUEVAS: si se
    // guarda el pedido con las viejas (ya borradas), TypeORM intenta
    // actualizarlas en cascada y pone su `orderId` en null.
    txOrder.items = rows;

    // Paso 4: descuento, notas y fecha de entrega (solo lo que vino en el DTO).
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

    // needsInvoice manda en el IVA del Paso 5: activarlo suma el
    // 16%, desactivarlo lo quita (los datos fiscales se conservan).
    if (dto.needsInvoice !== undefined) txOrder.needsInvoice = dto.needsInvoice;
    for (const field of BILLING_FIELDS) {
      if (dto[field] !== undefined) {
        txOrder[field] = normalizeBillingValue(field, dto[field]);
      }
    }

    // Paso 5: recalcular totales con lo ya abonado a crédito y
    // validar el piso otra vez, ya con los números definitivos.
    recomputeTotals(txOrder, rows, txPaidCents);
    const txAlreadyPaidCents = txOrder.depositCents + txPaidCents;
    if (txOrder.totalCents < txAlreadyPaidCents) {
      throw floorError(txOrder.totalCents, txAlreadyPaidCents);
    }
    await orderRepo.save(txOrder);

    // Paso 6: si es a crédito, replanear solo las parcialidades no pagadas.
    if (txOrder.paymentType === "CREDITO") {
      await adjustCreditForOrder(manager, txOrder);
    }

    // Paso 6b: sincronizar las notificaciones de faltante con la
    // verdad actual, DENTRO de la misma transacción: lo que ya no
    // falta se resuelve solo y lo nuevo que falta se avisa. La
    // emisión por socket va después de la transacción.
    stockShortages = txValidated.shortages;
    createdNotifications = await syncShortageNotifications(
      manager,
      txOrder,
      txValidated.shortages,
    );

    // Paso 7: recargar el pedido con sus relaciones para devolverlo completo.
    const reloaded = await orderRepo.findOne({
      where: { id: txOrder.id },
      relations: { customer: true, items: true },
    });
    if (!reloaded) throw new NotFoundError("Pedido no encontrado.");
    return reloaded;
  });
  // Avisar por socket solo las notificaciones recién creadas, ya
  // con la transacción confirmada (sin excluir a quien editó).
  notifyStockShortage(createdNotifications);
  return {
    ...toPublicOrder(saved),
    ...(stockShortages.length > 0 ? { stockShortages } : {}),
  };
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

/**
 * Restaura el stock reservado por los artículos con producto de un
 * pedido cancelado y resuelve sus notificaciones de faltante, en
 * la misma transacción: el pedido cancelado ya no necesita las
 * piezas, así que devuelve SOLO lo que sí se había apartado
 * (`reservedQuantity`, parcial si faltó stock; filas viejas sin el
 * dato = completo) y sus avisos de faltante dejan de ser verdad.
 * Con variante, la devolución va a LA VARIANTE (y al total del
 * producto); sin variante, al total del producto. Un artículo con
 * reserva 0 no mueve stock ni deja movimiento.
 */
// restoreReservedStock = restaurar stock reservado: devuelve al inventario lo reservado por un pedido que se cancela y resuelve sus avisos de faltante, dentro de la transacción de la cancelación.
async function restoreReservedStock(
  manager: EntityManager,
  order: OrderEntity,
  userId?: string | null,
): Promise<void> {
  for (const item of order.items ?? []) {
    if (!item.productId) continue;
    const reservedQuantity = item.reservedQuantity ?? item.quantity;
    if (reservedQuantity === 0) continue;
    await applyReservedStockChange(
      manager,
      item.productId,
      item.variantId ?? null,
      reservedQuantity,
      "LIBERACION",
      {
        reason: `Liberación por cancelación de pedido ${order.folio}`,
        orderId: order.id,
        createdByUserId: userId ?? null,
      },
    );
  }
  // Los avisos de faltante del pedido se resuelven solos aquí
  // mismo, junto con la devolución del stock.
  await resolveOrderNotifications(manager, order.id);
}

/**
 * Resuelve la cuenta destino del cobro del saldo a la entrega con
 * método libre: misma coherencia que un abono (banco exige cuenta
 * activa, efectivo la prohíbe), pero el 422 va por
 * `balanceBankAccountId`, que es como se llama el campo en
 * `PATCH /:id/status`.
 */
// resolveBalanceBankAccount = resolver cuenta destino del cobro a entrega: valida método + cuenta y devuelve id + etiqueta foto, remapeando el error a balanceBankAccountId.
async function resolveBalanceBankAccount(
  manager: EntityManager,
  method: BalancePaymentMethod,
  balanceBankAccountId: string | undefined,
): Promise<ResolvedBankAccount> {
  try {
    return await resolveBankAccountForPayment(
      manager,
      method,
      balanceBankAccountId,
    );
  } catch (error) {
    if (error instanceof ValidationError && error.details?.bankAccountId) {
      throw new ValidationError(error.message, {
        balanceBankAccountId: error.details.bankAccountId,
      });
    }
    throw error;
  }
}

export interface UpdateOrderStatusOptions {
  collectBalance?: boolean;
  collectMethod?: DepositMethod;
  collectBankAccountId?: string;
  confirmTransfer?: boolean;
  transferReference?: string;
}
/**
 * Resuelve la cuenta destino de la liquidación al entregar, con la
 * misma coherencia que un abono (banco exige cuenta activa,
 * efectivo la prohíbe), pero el error 422 nombra el campo del DTO
 * de entrega (`collectBankAccountId`) y no el de los abonos
 * (`bankAccountId`), para que el panel lo pinte en el selector de
 * cuenta de la liquidación. Mismo remapeo que
 * `resolveDepositBankAccount` hace para el anticipo.
 */
// resolveCollectBankAccount = resolver cuenta destino de la liquidación: valida método + cuenta de la entrega y devuelve id + etiqueta foto, con el 422 en `collectBankAccountId`.
async function resolveCollectBankAccount(
  manager: EntityManager,
  method: DepositMethod,
  collectBankAccountId: string | undefined,
): Promise<ResolvedBankAccount> {
  try {
    return await resolveBankAccountForPayment(
      manager,
      method,
      collectBankAccountId,
    );
  } catch (error) {
    if (error instanceof ValidationError && error.details?.bankAccountId) {
      throw new ValidationError(error.message, {
        collectBankAccountId: error.details.bankAccountId,
      });
    }
    throw error;
  }
}

async function insertSettlementPayment(
  manager: EntityManager,
  order: OrderEntity,
  input: {
    method: DepositMethod;
    bankAccount: ResolvedBankAccount;
    reference: string | null;
    userId: string | null | undefined;
  },
): Promise<number> {
  const amountCents = order.balanceCents;
  const createdByUserId = input.userId ?? order.createdByUserId;
  if (!createdByUserId) {
    // La ruta siempre trae el usuario autenticado; sin usuario no
    // hay quién firme el comprobante de la liquidación.
    throw new AppError(
      "No se pudo registrar la liquidación sin usuario.",
      500,
      "INTERNAL_ERROR",
    );
  }
  const paymentRepo = manager.getRepository(OrderPaymentEntity);
  await paymentRepo.save(
    paymentRepo.create({
      orderId: order.id,
      amountCents,
      method: input.method,
      kind: "LIQUIDACION",
      bankAccountId: input.bankAccount.bankAccountId,
      bankAccountLabel: input.bankAccount.bankAccountLabel,
      reference: input.reference,
      createdByUserId,
    }),
  );
  order.balanceCents = 0;
  if (input.method === "TRANSFERENCIA") {
    order.transferReference = input.reference;
  }
  return amountCents;
}
async function settleBalanceOnDelivery(
  manager: EntityManager,
  order: OrderEntity,
  userId: string | null | undefined,
  options: UpdateOrderStatusOptions,
): Promise<boolean> {
  // Paso 1: el método de la liquidación. Sin método solo se asume
  // efectivo en el pedido EFECTIVO de siempre; en TRANSFERENCIA
  // hay que decirlo explícito.
  const method =
    options.collectMethod ??
    (order.paymentType === "EFECTIVO" ? "EFECTIVO" : undefined);
  if (!method) {
    throw new ValidationError("Revisa los datos del formulario.", {
      collectMethod:
        "Indica cómo se liquidó el saldo: efectivo, transferencia o depósito.",
    });
  }
  // Paso 2: coherencia método + cuenta destino (cuenta activa
  // obligatoria en banco, prohibida en efectivo) y su etiqueta foto.
  const bankAccount = await resolveCollectBankAccount(
    manager,
    method,
    options.collectBankAccountId,
  );
  // Paso 3: la liquidación queda en el historial y el saldo en 0.
  const reference = options.transferReference?.trim()
    ? options.transferReference.trim()
    : null;
  const amountCents = await insertSettlementPayment(manager, order, {
    method,
    bankAccount,
    reference,
    userId,
  });
  // Paso 4: el ingreso entra a caja con su método y su cuenta. Sin
  // caja abierta se avisa con el flag, pero la liquidación y el
  // saldo en 0 ya quedaron: el operador registra el ingreso manual
  // en Caja cuando la abra.
  const recorded = await recordCashIncomeIfOpen(manager, {
    concept: `Liquidación al entregar — pedido ${order.folio}`,
    amountCents,
    paymentMethod: method,
    orderId: order.id,
    bankAccountId: bankAccount.bankAccountId,
    bankAccountLabel: bankAccount.bankAccountLabel,
    createdByUserId: userId ?? null,
  });
  return !recorded;
}
async function confirmTransferOnDelivery(
  manager: EntityManager,
  order: OrderEntity,
  userId: string | null | undefined,
  options: UpdateOrderStatusOptions,
): Promise<void> {
  const reference = options.transferReference?.trim()
    ? options.transferReference.trim()
    : null;
  await insertSettlementPayment(manager, order, {
    method: "TRANSFERENCIA",
    bankAccount: { bankAccountId: null, bankAccountLabel: null },
    reference,
    userId,
  });
}
/**
 * Cambiar el estado aplicando la máquina de transiciones
 * (`ALLOWED_TRANSITIONS` en `orders.types.ts`: movimiento libre entre
 * estados activos; los terminales ya no cambian). Al pasar a ENTREGADO
 * se fija `deliveredAt` y se avisa a los administradores por socket
 * (`order:delivered`); si la emisión falla, el cambio de estado ya está
 * guardado y no se revierte. Al pasar a CANCELADO se restaura el stock
 * reservado. `deliveredByUserId` es quien hizo la llamada: sus propios
 * sockets no reciben el aviso (él ya lo ve en su panel).
 *
 * Cobro a la entrega (`options.collectBalance`): solo con status
 * ENTREGADO + pago EFECTIVO + saldo pendiente se registra el INGRESO
 * en caja EN LA MISMA transacción que el cambio de estado y el saldo
 * queda en 0. Si no hay caja abierta, la entrega se hace igual y la
 * respuesta trae `cashSessionMissing: true` para avisar en el panel.
 * En CRÉDITO el saldo queda en el plan y en TRANSFERENCIA queda
 * pendiente: en esos casos el cobro se ignora.
 *
 * Confirmación de transferencia (`options.confirmTransfer`): solo con
 * status ENTREGADO + pago TRANSFERENCIA + saldo pendiente. El operador
 * confirma haber verificado la transferencia en el banco y el saldo
 * queda en 0 SIN tocar la caja (el esperado de caja suma todos los
 * INGRESO sin distinguir método: registrar ahí una transferencia
 * inflaría el efectivo del cierre). La referencia, si viene, se guarda
 * en `order.transferReference` para trazabilidad.
 */
// updateOrderStatus = actualizar estado del pedido: movimiento libre entre activos; al entregar fija la fecha, avisa a los admins y (si se pide) cobra el saldo en caja en la misma transacción.
export async function updateOrderStatus(
  id: string,
  status: OrderStatus,
  deliveredByUserId?: string | null,
  options?: UpdateOrderStatusOptions,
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
    // Liquidación al entregar: solo ENTREGADO + sin crédito + saldo
    // pendiente. En CRÉDITO se ignora por completo (el saldo queda
    // en el crédito, como siempre) y sin saldo no hay nada que
    // liquidar; en ambos casos ni el método ni la cuenta se validan.
    if (
      status === "ENTREGADO" &&
      order.paymentType !== "CREDITO" &&
      order.balanceCents > 0 &&
      options
    ) {
      if (options.collectBalance) {
        // Camino nuevo: liquidar con método libre + cuenta destino.
        // Manda sobre el legado: si vienen ambos, solo se liquida
        // una vez, por aquí.
        cashSessionMissing = await settleBalanceOnDelivery(
          manager,
          order,
          deliveredByUserId,
          options,
        );
      } else if (
        options.confirmTransfer &&
        order.paymentType === "TRANSFERENCIA"
      ) {
        // Camino legado: confirmar la transferencia sin tocar caja
        // ni pedir cuenta, como siempre.
        await confirmTransferOnDelivery(
          manager,
          order,
          deliveredByUserId,
          options,
        );
      }
    }
    order.status = status;
    await manager.getRepository(OrderEntity).save(order);
    if (status === "CANCELADO") {
      // Misma lógica que la cancelación con devolución, sin
      // devolución: devolver el stock reservado, resolver los
      // avisos de faltante y eliminar el crédito del pedido si lo
      // tenía, en esta misma transacción.
      await restoreReservedStock(manager, order, deliveredByUserId ?? null);
      await deleteCreditForOrder(manager, order.id);
    }
  });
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
/*export async function updateOrderStatus(
  id: string,
  status: OrderStatus,
  deliveredByUserId?: string | null,
  options?: {
    collectBalance?: boolean;
    confirmTransfer?: boolean;
    transferReference?: string;
    balancePaymentMethod?: BalancePaymentMethod;
    balanceBankAccountId?: string;
    balanceReference?: string;
  },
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
    // balancePaymentMethod = método de cobro del saldo: libre en
    // contado (EFECTIVO/TRANSFERENCIA legado equivalentes). En
    // crédito se ignora y el saldo sigue en el crédito.
    const balancePaymentMethod = options?.balancePaymentMethod;
    const collectWithFreeMethod =
      status === "ENTREGADO" &&
      balancePaymentMethod !== undefined &&
      order.paymentType !== "CREDITO" &&
      order.balanceCents > 0;
    if (collectWithFreeMethod) {
      // Primero la coherencia método + cuenta (422 con
      // balanceBankAccountId): si falla, la transacción revierte y
      // ni la entrega ni el cobro quedan a medias.
      const bankAccount = await resolveBalanceBankAccount(
        manager,
        balancePaymentMethod,
        options?.balanceBankAccountId,
      );
      const collectedCents = order.balanceCents;
      const recorded = await recordCashIncomeIfOpen(manager, {
        concept: `Cobro a entrega — pedido ${order.folio}`,
        amountCents: collectedCents,
        paymentMethod: balancePaymentMethod,
        orderId: order.id,
        bankAccountId: bankAccount.bankAccountId,
        bankAccountLabel: bankAccount.bankAccountLabel,
        createdByUserId: deliveredByUserId ?? null,
      });
      if (balancePaymentMethod === "EFECTIVO" && !recorded) {
        // Efectivo sin caja abierta: la entrega se hace, pero el
        // saldo NO se pone a cero ni se guarda el cobro (como
        // collectBalance hoy); el operador lo registra manual.
        cashSessionMissing = true;
      } else {
        // Cobro concretado: efectivo registrado en caja, o banco
        // (el dinero está en la cuenta aunque no haya sesión; si el
        // INGRESO no se pudo registrar, se avisa igual).
        if (!recorded) cashSessionMissing = true;
        order.balancePaymentMethod = balancePaymentMethod;
        order.balanceBankAccountId = bankAccount.bankAccountId;
        order.balanceBankAccountLabel = bankAccount.bankAccountLabel;
        order.balanceCollectedCents = collectedCents;
        const reference = options?.balanceReference?.trim() ?? "";
        order.balanceReference = reference ? reference : null;
        order.balanceCents = 0;
      }
    } else if (
      status === "ENTREGADO" &&
      options?.collectBalance &&
      order.paymentType === "EFECTIVO" &&
      order.balanceCents > 0
    ) {
      const recorded = await recordCashIncomeIfOpen(manager, {
        concept: `Cobro a entrega — pedido ${order.folio}`,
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
    // y la referencia se guarda en la orden; la caja no se toca. Solo
    // por el camino legado: con balancePaymentMethod manda el método
    // libre de arriba.
    if (
      !collectWithFreeMethod &&
      status === "ENTREGADO" &&
      options?.confirmTransfer &&
      order.paymentType === "TRANSFERENCIA" &&
      order.balanceCents > 0
    ) {
      order.balanceCents = 0;
      const reference = options.transferReference?.trim() ?? "";
      order.transferReference = reference ? reference : null;
    }
    order.status = status;
    await manager.getRepository(OrderEntity).save(order);
    if (status === "CANCELADO") {
      // Misma lógica que la cancelación con devolución, sin
      // devolución: devolver el stock reservado, resolver los
      // avisos de faltante y eliminar el crédito del pedido si lo
      // tenía, en esta misma transacción.
      await restoreReservedStock(manager, order, deliveredByUserId ?? null);
      await deleteCreditForOrder(manager, order.id);
    }
  });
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
}*/

/**
 * Abonar a un pedido SIN crédito: un pago posterior al anticipo que
 * baja el saldo. Todo en UNA transacción: se inserta el abono, baja
 * `balanceCents` y el INGRESO entra a caja con su método (y su
 * cuenta destino si es de banco) si hay una sesión abierta. Sin
 * caja abierta el abono se registra igual y la respuesta avisa
 * `cashSessionMissing: true`, con cualquier método (como el
 * anticipo): el operador lo registra manual en Caja.
 *
 * Reglas (422 por campo): pedido CANCELADO no recibe abonos; en un
 * pedido a CREDITO se abona a las parcialidades, no por aquí; el
 * monto no puede superar el saldo; TRANSFERENCIA/DEPOSITO exigen
 * cuenta destino activa y EFECTIVO no lleva cuenta (ver
 * `resolveBankAccountForPayment`). Un pedido ENTREGADO con saldo
 * pendiente sí puede recibir el abono que lo liquide.
 */
// registerOrderPayment = registrar abono: registra un pago a un pedido sin crédito, baja el saldo y mete el ingreso a caja con su método y cuenta.
export async function registerOrderPayment(
  id: string,
  dto: CreateOrderPaymentDto,
  userId: string,
): Promise<{
  order: PublicOrder;
  payment: PublicOrderPayment;
  cashSessionMissing?: true;
}> {
  let cashSessionMissing = false;
  const result = await AppDataSource.transaction(async (manager) => {
    // Paso 1: el pedido debe existir y poder recibir abonos.
    const orderRepo = manager.getRepository(OrderEntity);
    const order = await orderRepo.findOne({
      where: { id },
      relations: { customer: true, items: true },
    });
    if (!order) throw new NotFoundError("Pedido no encontrado.");
    if (order.status === "CANCELADO") {
      throw new ValidationError("Revisa los datos del formulario.", {
        status: "Un pedido cancelado no puede recibir abonos.",
      });
    }
    if (order.paymentType === "CREDITO") {
      throw new ValidationError("Revisa los datos del formulario.", {
        paymentType:
          "En un pedido a crédito se abona al crédito, no directamente a la orden.",
      });
    }
    // Paso 2: el abono no puede superar el saldo pendiente.
    if (dto.amountCents > order.balanceCents) {
      throw new ValidationError("Revisa los datos del formulario.", {
        amountCents: `El abono no puede ser mayor que el saldo pendiente (${order.balanceCents} centavos).`,
      });
    }
    // Paso 3: coherencia método + cuenta destino (cuenta activa
    // obligatoria en banco, prohibida en efectivo) y su etiqueta foto.
    const bankAccount = await resolveBankAccountForPayment(
      manager,
      dto.method,
      dto.bankAccountId,
    );
    // Paso 4: insertar el abono (el comprobante del pago).
    const paymentRepo = manager.getRepository(OrderPaymentEntity);
    const payment = await paymentRepo.save(
      paymentRepo.create({
        orderId: order.id,
        amountCents: dto.amountCents,
        method: dto.method,
        kind: "ABONO",
        bankAccountId: bankAccount.bankAccountId,
        bankAccountLabel: bankAccount.bankAccountLabel,
        reference: dto.reference?.trim() ? dto.reference.trim() : null,
        createdByUserId: userId,
      }),
    );
    // Paso 5: el saldo baja en la misma cantidad. Guardado PARCIAL
    // (solo id + saldo): guardar la entidad completa con sus
    // relaciones haría que TypeORM tocara artículos y cliente.
    order.balanceCents -= dto.amountCents;
    await orderRepo.save({ id: order.id, balanceCents: order.balanceCents });
    // Paso 6: el ingreso entra a caja con su método y su cuenta. En
    // efectivo suma al esperado; de banco queda registrado sin
    // inflar la gaveta. Sin caja abierta se avisa con el flag.
    const recorded = await recordCashIncomeIfOpen(manager, {
      concept: `Abono — pedido ${order.folio}`,
      amountCents: dto.amountCents,
      paymentMethod: dto.method,
      orderId: order.id,
      bankAccountId: bankAccount.bankAccountId,
      bankAccountLabel: bankAccount.bankAccountLabel,
      createdByUserId: userId,
    });
    cashSessionMissing = !recorded;
    // Paso 7: recargar el pedido para devolverlo con su saldo y
    // fechas ya actualizados.
    const reloaded = await orderRepo.findOne({
      where: { id: order.id },
      relations: { customer: true, items: true },
    });
    if (!reloaded) throw new NotFoundError("Pedido no encontrado.");
    return { order: reloaded, payment };
  });
  return {
    order: toPublicOrder(result.order),
    payment: toPublicOrderPayment(result.payment),
    ...(cashSessionMissing ? { cashSessionMissing: true as const } : {}),
  };
}
/*export async function registerOrderPayment(
  id: string,
  dto: CreateOrderPaymentDto,
  userId: string,
): Promise<{
  order: PublicOrder;
  payment: PublicOrderPayment;
  cashSessionMissing?: true;
}> {
  let cashSessionMissing = false;
  const result = await AppDataSource.transaction(async (manager) => {
    // Paso 1: el pedido debe existir y poder recibir abonos.
    const orderRepo = manager.getRepository(OrderEntity);
    const order = await orderRepo.findOne({
      where: { id },
      relations: { customer: true, items: true },
    });
    if (!order) throw new NotFoundError("Pedido no encontrado.");
    if (order.status === "CANCELADO") {
      throw new ValidationError("Revisa los datos del formulario.", {
        status: "Un pedido cancelado no puede recibir abonos.",
      });
    }
    if (order.paymentType === "CREDITO") {
      throw new ValidationError("Revisa los datos del formulario.", {
        paymentType:
          "En un pedido a crédito se abona a las parcialidades, no directamente a la orden.",
      });
    }
    // Paso 2: el abono no puede superar el saldo pendiente.
    if (dto.amountCents > order.balanceCents) {
      throw new ValidationError("Revisa los datos del formulario.", {
        amountCents: `El abono no puede ser mayor que el saldo pendiente (${order.balanceCents} centavos).`,
      });
    }
    // Paso 3: coherencia método + cuenta destino (cuenta activa
    // obligatoria en banco, prohibida en efectivo) y su etiqueta foto.
    const bankAccount = await resolveBankAccountForPayment(
      manager,
      dto.method,
      dto.bankAccountId,
    );
    // Paso 4: insertar el abono (el comprobante del pago).
    const paymentRepo = manager.getRepository(OrderPaymentEntity);
    const payment = await paymentRepo.save(
      paymentRepo.create({
        orderId: order.id,
        amountCents: dto.amountCents,
        method: dto.method,
        bankAccountId: bankAccount.bankAccountId,
        bankAccountLabel: bankAccount.bankAccountLabel,
        reference: dto.reference?.trim() ? dto.reference.trim() : null,
        createdByUserId: userId,
      }),
    );
    // Paso 5: el saldo baja en la misma cantidad. Guardado PARCIAL
    // (solo id + saldo): guardar la entidad completa con sus
    // relaciones haría que TypeORM tocara artículos y cliente.
    order.balanceCents -= dto.amountCents;
    await orderRepo.save({ id: order.id, balanceCents: order.balanceCents });
    // Paso 6: el ingreso entra a caja con su método y su cuenta. En
    // efectivo suma al esperado; de banco queda registrado sin
    // inflar la gaveta. Sin caja abierta se avisa con el flag.
    const recorded = await recordCashIncomeIfOpen(manager, {
      concept: `Abono — pedido ${order.folio}`,
      amountCents: dto.amountCents,
      paymentMethod: dto.method,
      orderId: order.id,
      bankAccountId: bankAccount.bankAccountId,
      bankAccountLabel: bankAccount.bankAccountLabel,
      createdByUserId: userId,
    });
    cashSessionMissing = !recorded;
    // Paso 7: recargar el pedido para devolverlo con su saldo y
    // fechas ya actualizados.
    const reloaded = await orderRepo.findOne({
      where: { id: order.id },
      relations: { customer: true, items: true },
    });
    if (!reloaded) throw new NotFoundError("Pedido no encontrado.");
    return { order: reloaded, payment };
  });
  return {
    order: toPublicOrder(result.order),
    payment: toPublicOrderPayment(result.payment),
    ...(cashSessionMissing ? { cashSessionMissing: true as const } : {}),
  };
}*/

/**
 * Historial de pagos de un pedido: sus abonos y sus devoluciones,
 * los más recientes primero. 404 si el pedido no existe (para no
 * confundir "sin pagos" con "pedido equivocado").
 */
// listOrderPayments = listar pagos del pedido: abonos y devoluciones del pedido, recientes primero.
export async function listOrderPayments(id: string): Promise<{
  payments: PublicOrderPayment[];
  refunds: PublicOrderRefund[];
  creditPayments: PublicOrderCreditPayment[];
}> {
  const order = await orders().findOneBy({ id });
  if (!order) throw new NotFoundError("Pedido no encontrado.");
  const payments = await AppDataSource.getRepository(OrderPaymentEntity).find({
    where: { orderId: id },
    order: { createdAt: "DESC", id: "ASC" },
  });
  const refunds = await AppDataSource.getRepository(OrderRefundEntity).find({
    where: { orderId: id },
    order: { createdAt: "DESC", id: "ASC" },
  });
  // Los abonos al crédito viven en `credit_payments`, enlazados al
  // crédito (no a la orden): primero se busca el crédito del
  // pedido y luego sus abonos. Sin crédito, lista vacía.
  const credit = await AppDataSource.getRepository(CreditEntity).findOneBy({
    orderId: id,
  });
  const creditPayments = credit
    ? await AppDataSource.getRepository(CreditPaymentEntity).find({
        where: { creditId: credit.id },
        order: { paidAt: "DESC", createdAt: "DESC", id: "ASC" },
      })
    : [];
  return {
    payments: payments.map(toPublicOrderPayment),
    refunds: refunds.map(toPublicOrderRefund),
    creditPayments: creditPayments.map(toPublicOrderCreditPayment),
  };
}

/**
 * Cancelar un pedido, con devolución opcional de lo ya pagado.
 *
 * La cancelación en sí es la de siempre (estado CANCELADO + devolver
 * el stock reservado + resolver los avisos de faltante), compartida
 * con el camino viejo `PATCH /:id/status`. Lo nuevo es la
 * DEVOLUCIÓN: monto editable con tope en lo pagado (anticipo +
 * abonos, o anticipo + parcialidades en crédito; el panel sugiere
 * devolver todo lo pagado). Sin objeto `refund` o con monto 0 se
 * cancela sin devolver y no se registra nada.
 *
 * Todo en UNA transacción: cancelar, insertar la devolución (solo
 * si el monto es mayor que 0) y registrar el EGRESO en caja con su
 * método y su cuenta si hay sesión abierta. En efectivo el egreso
 * baja el efectivo esperado; por transferencia/depósito no toca la
 * gaveta. Sin caja abierta la devolución queda registrada y la
 * respuesta avisa `cashSessionMissing: true`.
 *
 * Reglas (422 por campo): un pedido ya CANCELADO o ENTREGADO no se
 * puede cancelar (los terminales no cambian, como en la máquina de
 * estados; el camino viejo responde 400 en ese caso y este 422);
 * la devolución no puede superar lo pagado; monto mayor que 0 exige
 * método y la misma coherencia de cuenta que un abono.
 *
 * CRÉDITO: como hasta hoy, cancelar NO toca el crédito ni sus
 * parcialidades (quedan como estaban, con su saldo pendiente). La
 * devolución puede regresar anticipo + parcialidades ya pagadas,
 * pero el plan no se cancela ni se salda solo.
 */
// cancelOrder = cancelar pedido: cancela con la lógica de siempre y, si se pide, registra la devolución de lo pagado con su egreso en caja.
export async function cancelOrder(
  id: string,
  dto: CancelOrderDto,
  userId: string,
): Promise<{
  order: PublicOrder;
  refund: PublicOrderRefund | null;
  cashSessionMissing?: true;
}> {
  let cashSessionMissing = false;
  const result = await AppDataSource.transaction(async (manager) => {
    // Paso 1: el pedido debe existir y no ser terminal.
    const orderRepo = manager.getRepository(OrderEntity);
    const order = await orderRepo.findOne({
      where: { id },
      relations: { customer: true, items: true },
    });
    if (!order) throw new NotFoundError("Pedido no encontrado.");
    if (order.status === "CANCELADO" || order.status === "ENTREGADO") {
      throw new ValidationError("Revisa los datos del formulario.", {
        status: `Un pedido ${order.status} no se puede cancelar.`,
      });
    }
    // Paso 2: calcular lo ya pagado ANTES de cualquier borrado:
    // anticipo + abonos a la orden + abonos al crédito. Es el tope
    // de la devolución y lee `paidCents` del crédito, que se
    // elimina más abajo al cancelar. Sin `refund` o con monto 0 no
    // hay devolución que registrar, pero el total se calcula igual
    // para que el orden de los pasos sea siempre el mismo.
    const totalPaidCents = await getTotalPaidCents(manager, order);
    const refundDto = dto.refund;
    const refundAmountCents = refundDto?.amountCents ?? 0;
    let refund: OrderRefundEntity | null = null;
    if (refundDto && refundAmountCents > 0) {
      if (refundAmountCents > totalPaidCents) {
        throw new ValidationError("Revisa los datos del formulario.", {
          amountCents: `La devolución no puede ser mayor que lo ya pagado (${totalPaidCents} centavos).`,
        });
      }
      if (!refundDto.method) {
        throw new ValidationError("Revisa los datos del formulario.", {
          method: "Indica el método de la devolución.",
        });
      }
      // Coherencia método + cuenta (activa obligatoria en banco,
      // prohibida en efectivo) y su etiqueta foto.
      const bankAccount = await resolveBankAccountForPayment(
        manager,
        refundDto.method,
        refundDto.bankAccountId,
      );
      // Paso 3: insertar la devolución (solo con monto mayor que 0).
      const refundRepo = manager.getRepository(OrderRefundEntity);
      refund = await refundRepo.save(
        refundRepo.create({
          orderId: order.id,
          amountCents: refundAmountCents,
          method: refundDto.method,
          bankAccountId: bankAccount.bankAccountId,
          bankAccountLabel: bankAccount.bankAccountLabel,
          reference: refundDto.reference?.trim()
            ? refundDto.reference.trim()
            : null,
          createdByUserId: userId,
        }),
      );
      // Paso 4: el egreso entra a caja con su método y su cuenta.
      // Sin caja abierta la devolución queda registrada igual y se
      // avisa con el flag.
      const recorded = await recordCashExpenseIfOpen(manager, {
        concept: `Devolución — pedido ${order.folio}`,
        amountCents: refundAmountCents,
        paymentMethod: refundDto.method,
        orderId: order.id,
        bankAccountId: bankAccount.bankAccountId,
        bankAccountLabel: bankAccount.bankAccountLabel,
        createdByUserId: userId,
      });
      // console.log("recorded", JSON.stringify(recorded));
      cashSessionMissing = !recorded;
    } else if (refundDto && refundAmountCents < 0) {
      // El DTO ya exige monto >= 0; esto cubre llamadas directas al servicio.
      throw new ValidationError("Revisa los datos del formulario.", {
        amountCents: "El monto de la devolución no puede ser negativo.",
      });
    }
    // Paso 5: cancelar con la lógica compartida: estado, stock
    // reservado de vuelta, avisos de faltante resueltos y el
    // crédito del pedido eliminado (ya se calculó lo pagado y ya
    // quedó registrada la devolución con su egreso, si la hubo).
    order.status = "CANCELADO";
    await orderRepo.save({ id: order.id, status: order.status });
    await restoreReservedStock(manager, order, userId);
    await deleteCreditForOrder(manager, order.id);
    // Paso 6: recargar el pedido ya cancelado para la respuesta.
    const reloaded = await orderRepo.findOne({
      where: { id: order.id },
      relations: { customer: true, items: true },
    });
    if (!reloaded) throw new NotFoundError("Pedido no encontrado.");
    return { order: reloaded, refund };
  });
  return {
    order: toPublicOrder(result.order),
    refund: result.refund ? toPublicOrderRefund(result.refund) : null,
    ...(cashSessionMissing ? { cashSessionMissing: true as const } : {}),
  };
}

/**
 * Formato de los datos fiscales QUE SÍ VIENEN: RFC, código postal
 * y correo. Es defensa del servicio (el DTO ya valida lo mismo con
 * class-validator): si el servicio se llama sin pasar por el DTO,
 * un formato inválido sigue siendo 422 con el campo nombrado.
 * Un campo vacío o ausente NO es error: los datos fiscales son
 * opcionales y se pueden completar después en edición.
 */
// validateBillingFormats = validar formatos fiscales: revisa RFC, código postal y correo solo si traen valor; vacío no bloquea.
function validateBillingFormats(billing: BillingData): void {
  const errors: Record<string, string> = {};
  if (
    billing.billingRfc?.trim() &&
    !RFC_PATTERN.test(billing.billingRfc.trim().toUpperCase())
  ) {
    errors.billingRfc = "El RFC no tiene un formato válido.";
  }
  if (Object.keys(errors).length > 0) {
    throw new ValidationError("Revisa los datos del formulario.", errors);
  }
}

// normalizeBillingValue = normalizar valor fiscal: recorta espacios y pasa "" a null; el RFC además va en mayúsculas.
function normalizeBillingValue(
  field: BillingField,
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return field === "billingRfc" ? trimmed.toUpperCase() : trimmed;
}
