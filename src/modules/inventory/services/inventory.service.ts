import type { EntityManager } from "typeorm";
import { AppDataSource } from "../../../config/data-source.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../../errors/http-errors.js";
import { ProductEntity } from "../entities/product.entity.js";
import { pageSkip, toPage, type Page } from "../../../common/pagination.js";
import { StockAlertEventEntity } from "../entities/stock-alert-event.entity.js";
import {
  StockMovementEntity,
  type StockMovementType,
} from "../entities/stock-movement.entity.js";
import type { AdjustStockDto } from "../dtos/adjust-stock.dto.js";
import type { RestockDto } from "../dtos/restock.dto.js";
import type { AlertConfigDto } from "../dtos/alert-config.dto.js";
import type { UpdateProductDto } from "../dtos/update-product.dto.js";
import type { ListProductsQueryDto } from "../dtos/list-products-query.dto.js";
import type { CreateProductDto } from "../dtos/create-product.dto.js";

// Forma publica de un producto todo lo que el pane necesita para la tabla
export interface PublicProduct {
  id: string;
  name: string;
  sku: string;
  category: string | null;
  unit: string;
  priceCents: number;
  costCents: number;
  stock: number;
  minStock: number;
  alertThreshold: number;
  alertEnabled: boolean;
  alertOperator: string;
  isActive: boolean;
  lowStock: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicStockMovement {
  id: string;
  productId: string;
  type: string;
  quantityDelta: number;
  reason: string | null;
  orderId: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface PublicStockAlert {
  id: string;
  productId: string;
  productName: string | null;
  stockAtAlert: number;
  threshold: number;
  status: string;
  createdAt: Date;
  resolvedAt: Date | null;
}

// isLowStock - verificar stock bajo: dice si el stock cruzó el umbral segun la configuración de alerta del producto
export function isLowStock(product: ProductEntity): boolean {
  if (!product.alertEnabled) return false;
  return product.alertOperator === "MENOR_O_IGUAL"
    ? product.stock <= product.alertThreshold
    : product.stock < product.alertThreshold;
}

// toPublicProduct - convertir producto a public, arma la forma que ve el panel de un producto, con su marca de stock
export function toPublicProduct(product: ProductEntity): PublicProduct {
  return {
    id: product.id,
    name: product.name,
    sku: product.sku,
    category: product.category,
    unit: product.unit,
    priceCents: product.priceCents,
    costCents: product.costCents,
    stock: product.stock,
    minStock: product.minStock,
    alertThreshold: product.alertThreshold,
    alertEnabled: product.alertEnabled,
    alertOperator: product.alertOperator,
    isActive: product.isActive,
    lowStock: isLowStock(product),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

//toPublicStockMovement = convertir movimeinto a public: arma la forma que ve el panel de un movimiento de inventario
export function toPublicStockMovement(
  m: StockMovementEntity,
): PublicStockMovement {
  return {
    id: m.id,
    productId: m.productId,
    type: m.type,
    quantityDelta: m.quantityDelta,
    reason: m.reason,
    orderId: m.orderId,
    createdByUserId: m.createdByUserId,
    createdAt: m.createdAt,
  };
}

// toPublicStockAlert = convertir alerta a publica: arma la forma que ve el panel de una alerta de stock.
export function toPublicStockAlert(
  event: StockAlertEventEntity,
  productName?: string | null,
): PublicStockAlert {
  return {
    id: event.id,
    productId: event.productId,
    productName: productName ?? event.product?.name ?? null,
    stockAtAlert: event.stockAtAlert,
    threshold: event.threshold,
    status: event.status,
    createdAt: event.createdAt,
    resolvedAt: event.resolvedAt,
  };
}

function products() {
  return AppDataSource.getRepository(ProductEntity);
}

async function getProductOr404(id: string): Promise<ProductEntity> {
  const product = await products().findOneBy({ id });
  if (!product) throw new NotFoundError("Producto no encontrado.");
  return product;
}

/**
 * Revisa la alerta tras un cambio de stock: si la alerta está habilitada, el stock cruza el umbral, segun el operador y No hay
 * un evento ACTIVA para ese producto, crea uno nuevo. Solo uno activo por producto. mientras siga activa no se duplicara.
 * manager es el de la trnasaccion que cambio el stock
 */
// checkStockAlert - revisar alerta de stock: crea un evento ACTIVA si el stock cruzó el unbral y no hay uno activo.
export async function checkStockAlert(
  manager: EntityManager,
  product: ProductEntity,
): Promise<void> {
  if (!product.alertEnabled || !isLowStock(product)) return;

  const alertRepo = manager.getRepository(StockAlertEventEntity);
  const active = await alertRepo.findOne({
    where: { productId: product.id, status: "ACTIVA" },
  });
  if (active) return;
  await alertRepo.save(
    alertRepo.create({
      productId: product.id,
      stockAtAlert: product.stock,
      threshold: product.alertThreshold,
      status: "ACTIVA",
    }),
  );
}

/**
 * Aplica un cambio de stock dentro de una transaccion y registra el movimiento con su signo.
 * Lo usan restock, adjust y la reserva de pedidos: un solo sitio que garantiza stock + movimiento + alerta jusnto o nada
 */
// applyStockChange = aplicar cambio de stock: mueve el stock, registra el movimiento y revisa la alerta, todo junto
export async function applyStockChange(
  manager: EntityManager,
  product: ProductEntity,
  quantityDelta: number,
  type: StockMovementType,
  opts: {
    reason?: string | null;
    orderId?: string | null;
    createdByUserId?: string | null;
  } = {},
): Promise<ProductEntity> {
  const productRepo = manager.getRepository(ProductEntity);
  product.stock += quantityDelta;
  if (product.stock < 0) {
    throw new BadRequestError(
      `No hay suficiente stock de ${product.name} (disponible: ${product.stock - quantityDelta}).`,
    );
  }
  await productRepo.save(product);
  const movementRepo = manager.getRepository(StockMovementEntity);
  await movementRepo.save(
    movementRepo.create({
      productId: product.id,
      type,
      quantityDelta,
      reason: opts.reason ?? null,
      orderId: opts.orderId ?? null,
      createdByUserId: opts.createdByUserId ?? null,
    }),
  );
  await checkStockAlert(manager, product);
  return product;
}

// create Product - crear producto registra un producto del catálogo con nombre y SKU unicos.
export async function createProduct(
  dto: CreateProductDto,
): Promise<PublicProduct> {
  const byName = await products().findOneBy({ name: dto.name });
  if (byName) {
    throw new ConflictError("Ya existe un producto con ese nombre.", {
      name: "Ya existe un producto con ese nombre.",
    });
  }
  const bySku = await products().findOneBy({ sku: dto.sku });
  if (bySku) {
    throw new ConflictError("Ya existe un producto con ese SKU.", {
      sku: "Ya existe un producto con ese SKU.",
    });
  }
  const product = await products().save(
    products().create({
      name: dto.name,
      sku: dto.sku,
      category: dto.category ?? null,
      unit: dto.unit ?? "pieza",
      priceCents: dto.priceCents,
      costCents: dto.costCents ?? 0,
      stock: dto.stock ?? 0,
      minStock: dto.minStock ?? 0,
      alertThreshold: dto.alertThreshold ?? 0,
      alertEnabled: dto.alertsEnabled ?? true,
      alertOperator: dto.alertOperator ?? "MENOR_QUE",
      isActive: true,
    }),
  );
  return toPublicProduct(product);
}

// listProducts - listar productos, lista paginada con filtros por búsqueda, categorias y stock bajo.
export async function listProducts(
  query: ListProductsQueryDto,
): Promise<Page<PublicProduct>> {
  const { page, limit, search, category, lowStock } = query;

  const qb = products().createQueryBuilder("product");

  if (search) {
    const term = `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`;
    qb.andWhere("(product.name ILIKE :term OR product.sku ILIKE :term)", {
      term,
    });
  }
  if (category) qb.andWhere("product.category = :category", { category });
  if (lowStock) {
    // stock bajo segun la configuracion de cada producto: por debajo del umbral o igual segun el operador y con la alerta habilitada
    qb.andWhere("product.alertEnabled = true").andWhere(
      "(product.alertOperator = :op AND product.stock < product.alertThreshold) OR (product.alertOperator = :op2 AND product.stock <= product.alertThreshold)",
      { op: "MENOR_QUE", op2: "MENOR_O_IGUAL" },
    );
  }
  qb.orderBy("product.name", "ASC").addOrderBy("product.id", "ASC");
  const [all, total] = await qb
    .skip(pageSkip(page, limit))
    .take(limit)
    .getManyAndCount();
  return toPage(all.map(toPublicProduct), total, page, limit);
}

// getProductById = obtener producto por id: devuelve un producto, o 404
export async function getProductById(id: string): Promise<PublicProduct> {
  return toPublicProduct(await getProductOr404(id));
}

// updateProduct - actualizar producto cambia los datos del producto y revisa si su alerta debe dispararse
export async function updateProduct(
  id: string,
  dto: UpdateProductDto,
): Promise<PublicProduct> {
  const product = await getProductOr404(id);
  if (dto.name && dto.name === product.name) {
    const clash = await products().findOneBy({ name: dto.name });
    if (clash) {
      throw new ConflictError("Ya existe un producto con ese nombre.", {
        name: "Ya existe un producto con ese nombre.",
      });
    }
  }
  if (dto.sku && dto.sku !== product.sku) {
    const clash = await products().findOneBy({ sku: dto.sku });
    if (clash) {
      throw new ConflictError("Ya existe un producto con ese SKU.", {
        sku: "Ya existe un producto con ese SKU.",
      });
    }
  }
  Object.assign(product, {
    ...(dto.name !== undefined ? { name: dto.name } : {}),
    ...(dto.sku !== undefined ? { sku: dto.sku } : {}),
    ...(dto.category !== undefined ? { category: dto.category } : {}),
    ...(dto.unit !== undefined ? { unit: dto.unit } : {}),
    ...(dto.priceCents !== undefined ? { priceCents: dto.priceCents } : {}),
    ...(dto.costCents !== undefined ? { costCents: dto.costCents } : {}),
    ...(dto.minStock !== undefined ? { minStock: dto.minStock } : {}),
    ...(dto.alertThreshold !== undefined
      ? { alertThreshold: dto.alertThreshold }
      : {}),
    ...(dto.alertEnabled !== undefined
      ? { alertEnabled: dto.alertEnabled }
      : {}),
    ...(dto.alertOperator !== undefined
      ? { alertOperator: dto.alertOperator }
      : {}),
    ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
  });

  const saved = await products().save(product);
  // Cambiar la config puede activar la alerta (umbral subido por encima del stock).
  await AppDataSource.transaction(async (manager) => {
    await checkStockAlert(manager, saved);
  });
  return toPublicProduct(await getProductOr404(id));
}

// updateAlertConfig - actualizar configuración de alerta, umbral, operador o si la alerta está habilitada
export async function updateAlertConfig(
  id: string,
  dto: AlertConfigDto,
): Promise<PublicProduct> {
  const product = await getProductOr404(id);
  Object.assign(product, {
    ...(dto.alertThreshold !== undefined
      ? { alertThreshold: dto.alertThreshold }
      : {}),
    ...(dto.alertEnabled !== undefined
      ? { alertEnabled: dto.alertEnabled }
      : {}),
    ...(dto.alertOperator !== undefined
      ? { alertOperator: dto.alertOperator }
      : {}),
  });
  const saved = await products().save(product);
  await AppDataSource.transaction(async (manager) => {
    await checkStockAlert(manager, saved);
  });
  return toPublicProduct(await getProductOr404(id));
}

//restockProduct = reabastecer producto: suma unidades al stock y registra una Entrada
export async function restockProduct(
  id: string,
  dto: RestockDto,
  userId: string,
): Promise<PublicProduct> {
  const saved = await AppDataSource.transaction(async (manager) => {
    const product = await manager
      .getRepository(ProductEntity)
      .findOneBy({ id });
    if (!product) throw new NotFoundError("Producto no encontrado.");
    return applyStockChange(manager, product, dto.quantity, "ENTRADA", {
      reason: dto.reason ?? "Reabastecimiento",
      createdByUserId: userId,
    });
  });
  return toPublicProduct(saved);
}

// adjustStock - ajustar stock: fija el stock a un valor y registra el AJUSTE con la diferencia calculada
export async function adjustStock(
  id: string,
  dto: AdjustStockDto,
  userId: string,
): Promise<PublicProduct> {
  const saved = await AppDataSource.transaction(async (manager) => {
    const product = await manager
      .getRepository(ProductEntity)
      .findOneBy({ id });
    if (!product) throw new NotFoundError("Producto no encontrado.");
    const delta = dto.stock - product.stock;
    if (delta === 0) return product;
    return applyStockChange(manager, product, delta, "AJUSTE", {
      reason: dto.reason ?? "Ajuste de inventario",
      createdByUserId: userId,
    });
  });
  return toPublicProduct(saved);
}

// listStockMovements - Listar movimientos de stock: historial paginado de entradas, salidas y ajustes de un producto
export async function listStockMovements(
  productId: string,
  pagination: { page: number; limit: number },
): Promise<Page<PublicStockMovement>> {
  await getProductOr404(productId);
  const { page, limit } = pagination;
  const repo = AppDataSource.getRepository(StockMovementEntity);
  const [all, total] = await repo.findAndCount({
    where: { productId },
    order: { createdAt: "DESC", id: "ASC" },
    skip: pageSkip(page, limit),
    take: limit,
  });
  return toPage(all.map(toPublicStockMovement), total, page, limit);
}

// listStockAlerts - listar alertas de stock, alertas paginadas, con filtro por estado ACTIVA o RESUELTA
export async function listStockAlerts(query: {
  page: number;
  limit: number;
  status?: string;
}): Promise<Page<PublicStockAlert>> {
  const { page, limit, status } = query;
  const repo = AppDataSource.getRepository(StockAlertEventEntity);
  const qb = repo
    .createQueryBuilder("alert")
    .leftJoinAndSelect("alert.product", "product");
  if (status) qb.andWhere("alert.status = :status", { status });
  qb.orderBy("alert.createdAt", "DESC").addOrderBy("alert.id", "ASC");

  const [all, total] = await qb
    .skip(pageSkip(page, limit))
    .take(limit)
    .getManyAndCount();
  return toPage(
    all.map((a) => toPublicStockAlert(a)),
    total,
    page,
    limit,
  );
}

// resolveStockAlert = resolver alerta de stock: marca una alerta ACTIVA como RESUELTA con su fecha.
export async function resolveStockAlert(id: string): Promise<PublicStockAlert> {
  const repo = AppDataSource.getRepository(StockAlertEventEntity);
  const alert = await repo.findOne({
    where: { id },
    relations: { product: true },
  });
  if (!alert) throw new NotFoundError("Alerta no encontrada.");
  if (alert.status === "ACTIVA") {
    alert.status = "RESUELTA";
    alert.resolvedAt = new Date();
    await repo.save(alert);
  }
  return toPublicStockAlert(alert);
}
