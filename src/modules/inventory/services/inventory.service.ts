import { In, type EntityManager } from "typeorm";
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
import { randomBytes } from "node:crypto";
import { ProductVariantEntity } from "../entities/product-variant.entity.js";
import type {
  ProductOptionGroupInputDto,
  ProductVariantInputDto,
} from "../dtos/inventory.dto.ts.js";
import { ProductOptionEntity } from "../entities/product-option.entity.js";
import { ProductOptionGroupEntity } from "../entities/product-option-group.entity.js";
import { validateCatalogTree } from "../catalog-validation.js";

export interface PublicProductVariant {
  id: string;
  attributes: Record<string, string>;
  stock: number;
  sortOrder: number;
}

// Forma publica de una opcion: su etiqueta y lo que suma al precio base
export interface PublicProductOption {
  id: string;
  label: string;
  priceDeltaCents: number;
  sortOrder: number;
}

// Forma publica de un grupo de opciones, con sus opciones ordenadas
export interface PublicProductOptionGroup {
  id: string;
  name: string;
  type: string;
  required: boolean;
  sortOrder: number;
  options: PublicProductOption[];
}

// Forma publica de un producto todo lo que el pane necesita para la tabla
export interface PublicProduct {
  id: string;
  name: string;
  sku: string;
  description: string | null;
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
  variants: PublicProductVariant[];
  optionGroups: PublicProductOptionGroup[];
  /** Stock total: suma de variantes, o el stock del producto si no tiene. */
  totalStock: number;
  /** Variantes con stock bajo (0 < stock <= umbral); sin variantes, 1 si el producto está bajo. */
  lowStockCount: number;
  /** Variantes agotadas (stock 0); sin variantes, 1 si el producto está en 0. */
  outOfStockCount: number;

  variantsCount: number;
  optionGroupsCount: number;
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
export function isVariantLowStock(
  variant: { stock: number },
  alertThreshold: number,
): boolean {
  return variant.stock > 0 && variant.stock <= alertThreshold;
}

// toPublicProduct - convertir producto a public, arma la forma que ve el panel de un producto, con su marca de stock
export function toPublicProduct(product: ProductEntity): PublicProduct {
  const variants = (product.variants ?? [])
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const optionGroups = (product.optionGroups ?? [])
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const hasVariants = variants.length > 0;

  const lowStockCount = hasVariants
    ? variants.filter((v) => isVariantLowStock(v, product.alertThreshold))
        .length
    : isLowStock(product)
      ? 1
      : 0;
  const outOfStockCount = hasVariants
    ? variants.filter((v) => v.stock === 0).length
    : product.stock === 0
      ? 1
      : 0;
  return {
    id: product.id,
    name: product.name,
    sku: product.sku,
    description: product.description ?? null,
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
    lowStock: hasVariants
      ? variants.some((v) => isVariantLowStock(v, product.alertThreshold))
      : isLowStock(product),
    variants: variants.map((v) => ({
      id: v.id,
      attributes: v.attributes,
      stock: v.stock,
      sortOrder: v.sortOrder,
    })),
    optionGroups: optionGroups.map((g) => ({
      id: g.id,
      name: g.name,
      type: g.type,
      required: g.required,
      sortOrder: g.sortOrder,
      options: (g.options ?? [])
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((o) => ({
          id: o.id,
          label: o.label,
          priceDeltaCents: o.priceDeltaCents,
          sortOrder: o.sortOrder,
        })),
    })),
    totalStock: hasVariants
      ? variants.reduce((sum, v) => sum + v.stock, 0)
      : product.stock,
    lowStockCount,
    variantsCount: (product.variants ?? []).length,
    optionGroupsCount: (product.optionGroups ?? []).length,
    outOfStockCount,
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

/**
 * Revisa la alerta tras un cambio de stock: si la alerta está
 * habilitada, el stock cruza el umbral según el operador y NO hay
 * un evento ACTIVA para ese producto, crea uno nuevo. Solo uno
 * activo por producto: mientras siga activa no se duplica.
 * `manager` es el de la transacción que cambió el stock.
 */
// checkStockAlert = revisar alerta de stock: crea un evento ACTIVA si el stock cruzó el umbral y no hay uno activo.
//
// DECISIÓN (temporada): las alertas de stock bajo SOLO aplican
// mientras el artículo está activo. Un producto en pausa no genera
// eventos aunque su stock esté bajo el umbral — de nada sirve
// avisar de algo que no se vende esta temporada. Al reactivarlo,
// la alerta se reevalúa en el siguiente cambio de stock o de
// configuración (restock, ajuste, PATCH), que es cuando vuelve a
// llamarse esta función.
export async function checkStockAlert(
  manager: EntityManager,
  product: ProductEntity,
): Promise<void> {
  if (!product.isActive) return;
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

// slugifyName = hacer slug: quita acentos y deja solo letras y números separados por guiones, para el SKU autogenerado.
function slugifyName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, 40) || "ARTICULO";
}

// generateUniqueSku = generar SKU único: slug del nombre + sufijo corto aleatorio (PLAYERA-NINO-7K2Q); si choca con otro SKU, reintenta con otro sufijo.
async function generateUniqueSku(
  manager: EntityManager,
  name: string,
): Promise<string> {
  const productRepo = manager.getRepository(ProductEntity);
  const base = slugifyName(name);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = randomBytes(2).toString("hex").toUpperCase();
    const sku = `${base}-${suffix}`;
    const clash = await productRepo.findOneBy({ sku });
    if (!clash) return sku;
  }
  throw new ConflictError(
    "No se pudo generar un SKU único para este producto.",
    {
      sku: "No se pudo generar un SKU único para este producto.",
    },
  );
}

// saveVariants = guardar variantes: crea las variantes en el orden en que llegaron (sortOrder = posición).
async function saveVariants(
  manager: EntityManager,
  productId: string,
  variants: ProductVariantInputDto[],
): Promise<void> {
  const variantRepo = manager.getRepository(ProductVariantEntity);
  for (let i = 0; i < variants.length; i += 1) {
    const variant = variants[i];
    await variantRepo.save(
      variantRepo.create({
        productId,
        attributes: variant!.attributes,
        stock: variant!.stock,
        sortOrder: i,
      }),
    );
  }
}

// saveOptionGroups = guardar grupos de opciones: crea cada grupo con sus opciones, en el orden en que llegaron.
async function saveOptionGroups(
  manager: EntityManager,
  productId: string,
  groups: ProductOptionGroupInputDto[],
): Promise<void> {
  const groupRepo = manager.getRepository(ProductOptionGroupEntity);
  const optionRepo = manager.getRepository(ProductOptionEntity);
  for (let gi = 0; gi < groups.length; gi += 1) {
    const group = groups[gi];
    const savedGroup = await groupRepo.save(
      groupRepo.create({
        productId,
        name: group!.name,
        type: group!.type,
        required: group!.required ?? false,
        sortOrder: gi,
      }),
    );
    for (let oi = 0; oi < group!.options.length; oi += 1) {
      const option = group!.options[oi];
      await optionRepo.save(
        optionRepo.create({
          groupId: savedGroup.id,
          label: option!.label,
          priceDeltaCents: option!.priceDeltaCents,
          sortOrder: oi,
        }),
      );
    }
  }
}

// replaceVariants = reemplazar variantes: borra las que había y guarda las nuevas, en la misma transacción.
async function replaceVariants(
  manager: EntityManager,
  productId: string,
  variants: ProductVariantInputDto[],
): Promise<void> {
  await manager.getRepository(ProductVariantEntity).delete({ productId });
  await saveVariants(manager, productId, variants);
}

// replaceOptionGroups = reemplazar grupos de opciones: borra opciones y grupos viejos y guarda los nuevos, en la misma transacción.
async function replaceOptionGroups(
  manager: EntityManager,
  productId: string,
  groups: ProductOptionGroupInputDto[],
): Promise<void> {
  const groupRepo = manager.getRepository(ProductOptionGroupEntity);
  const optionRepo = manager.getRepository(ProductOptionEntity);
  const existing = await groupRepo.find({
    where: { productId },
    select: { id: true },
  });
  if (existing.length > 0) {
    await optionRepo.delete({ groupId: In(existing.map((g) => g.id)) });
  }
  await groupRepo.delete({ productId });
  await saveOptionGroups(manager, productId, groups);
}

// assertProductHasNoVariants = exigir producto sin variantes: restock y ajuste mueven el stock del producto; con variantes el stock es la suma y solo se ajusta editando el producto.
async function assertProductHasNoVariants(
  manager: EntityManager,
  productId: string,
): Promise<void> {
  const count = await manager
    .getRepository(ProductVariantEntity)
    .countBy({ productId });
  if (count > 0) {
    throw new BadRequestError(
      "Este producto tiene variantes: ajusta el stock editando el producto, variante por variante.",
    );
  }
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

// getProductById = obtener producto por id: devuelve un producto, o 404
export async function getProductById(id: string): Promise<PublicProduct> {
  // return toPublicProduct(await getProductOr404(id));
  return toPublicProduct(await getProductWithTree(id));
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

// create Product - crear producto registra un producto del catálogo con nombre y SKU unicos.
export async function createProduct(
  dto: CreateProductDto,
): Promise<PublicProduct> {
  validateCatalogTree(dto.variants, dto.optionGroups);
  return AppDataSource.transaction(async (manager) => {
    const productRepo = manager.getRepository(ProductEntity);
    const byName = await productRepo.findOneBy({ name: dto.name });
    if (byName) {
      throw new ConflictError("Ya existe un producto con ese nombre.", {
        name: "Ya existe un producto con ese nombre.",
      });
    }
    const sku = dto.sku?.trim() || (await generateUniqueSku(manager, dto.name));
    const bySku = await productRepo.findOneBy({ sku });
    if (bySku) {
      throw new ConflictError("Ya existe un producto con ese SKU.", {
        sku: "Ya existe un producto con ese SKU.",
      });
    }
    const variants = dto.variants ?? [];
    const stock =
      variants.length > 0
        ? variants.reduce((sum, v) => sum + v.stock, 0)
        : (dto.stock ?? 0);
    const product = await productRepo.save(
      productRepo.create({
        name: dto.name,
        sku,
        description: dto.description?.trim() || null,
        category: dto.category ?? null,
        unit: dto.unit ?? "pieza",
        priceCents: dto.priceCents,
        costCents: dto.costCents ?? 0,
        stock,
        minStock: dto.minStock ?? 0,
        alertThreshold: dto.alertThreshold ?? 0,
        alertEnabled: dto.alertEnabled ?? true,
        alertOperator: dto.alertOperator ?? "MENOR_QUE",
        isActive: dto.isActive ?? true,
      }),
    );
    await saveVariants(manager, product.id, variants);
    await saveOptionGroups(manager, product.id, dto.optionGroups ?? []);
    return toPublicProduct(await getProductWithTreeTx(manager, product.id));
  });
}

// updateProduct = actualizar producto: cambia los datos del producto y revisa si su alerta debe dispararse.
// Si viene `variants` o `optionGroups`, reemplaza ese árbol completo en la misma transacción; si no viene la clave, el árbol se queda como está.
export async function updateProduct(
  id: string,
  dto: UpdateProductDto,
): Promise<PublicProduct> {
  validateCatalogTree(dto.variants, dto.optionGroups);
  return AppDataSource.transaction(async (manager) => {
    const productRepo = manager.getRepository(ProductEntity);
    const product = await productRepo.findOneBy({ id });
    if (!product) throw new NotFoundError("Producto no encontrado.");
    if (dto.name && dto.name !== product.name) {
      const clash = await productRepo.findOneBy({ name: dto.name });
      if (clash) {
        throw new ConflictError("Ya existe un producto con ese nombre.", {
          name: "Ya existe un producto con ese nombre.",
        });
      }
    }
    if (dto.sku && dto.sku !== product.sku) {
      const clash = await productRepo.findOneBy({ sku: dto.sku });
      if (clash) {
        throw new ConflictError("Ya existe un producto con ese SKU.", {
          sku: "Ya existe un producto con ese SKU.",
        });
      }
    }

    Object.assign(product, {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.sku !== undefined ? { sku: dto.sku } : {}),
      ...(dto.description !== undefined
        ? { description: dto.description?.trim() || null }
        : {}),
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

    if (dto.variants !== undefined) {
      await replaceVariants(manager, id, dto.variants);
      product.stock = dto.variants.reduce((sum, v) => sum + v.stock, 0);
    }
    if (dto.optionGroups !== undefined) {
      await replaceOptionGroups(manager, id, dto.optionGroups);
    }
    const saved = await productRepo.save(product);
    // Cambiar la config puede activar la alerta (umbral subido por encima del stock).
    await checkStockAlert(manager, saved);
    return toPublicProduct(await getProductWithTreeTx(manager, id));
  });
}

// isProductLowStockForFilter = producto con stock bajo para el filtro: sin variantes, la regla actual a nivel producto (alerta habilitada + operador); con variantes, alguna variante con 0 < stock <= umbral.
function isProductLowStockForFilter(product: ProductEntity): boolean {
  const variants = product.variants ?? [];
  if (variants.length > 0) {
    return variants.some((v) => isVariantLowStock(v, product.alertThreshold));
  }
  return isLowStock(product);
}

// listProducts = listar productos: lista paginada con filtros por búsqueda, categoría, activo y stock bajo.
// El filtro de stock bajo cuenta el producto si (sin variantes, la
// regla actual a nivel producto) O (alguna variante con 0 < stock <=
// umbral). Un producto con todas sus variantes en 0 NO es "stock
// bajo": es agotado, y se ve con outOfStockCount.
export async function listProducts(
  query: ListProductsQueryDto,
): Promise<Page<PublicProduct>> {
  const { page, limit, search, category, lowStock, isActive } = query;
  const qb = products()
    .createQueryBuilder("product")
    .leftJoinAndSelect("product.variants", "variant")
    .leftJoinAndSelect("product.optionGroups", "optionGroup")
    .leftJoinAndSelect("optionGroup.options", "option");
  if (search) {
    const term = `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`;
    qb.andWhere("(product.name ILIKE :term OR product.sku ILIKE :term)", {
      term,
    });
  }
  if (category) qb.andWhere("product.category = :category", { category });
  if (isActive !== undefined) {
    qb.andWhere("product.isActive = :isActive", { isActive });
  }
  qb.orderBy("product.name", "ASC")
    .addOrderBy("product.id", "ASC")
    .addOrderBy("variant.sortOrder", "ASC")
    .addOrderBy("optionGroup.sortOrder", "ASC")
    .addOrderBy("option.sortOrder", "ASC");
  if (lowStock) {
    // El filtro de stock bajo mezcla la regla a nivel producto con
    // la regla por variante: en SQL serían subconsultas EXISTS
    // correlacionadas, y pg-mem no las resuelve dentro del DISTINCT
    // que TypeORM arma para paginar con joins. El catálogo es
    // pequeño: se cargan los candidatos y se filtra en memoria,
    // como hace el dashboard con sus agrupaciones.
    const all = await qb.getMany();
    const filtered = all.filter(isProductLowStockForFilter);
    const start = pageSkip(page, limit);
    return toPage(
      filtered.slice(start, start + limit).map(toPublicProduct),
      filtered.length,
      page,
      limit,
    );
  }
  const [all, total] = await qb
    .skip(pageSkip(page, limit))
    .take(limit)
    .getManyAndCount();
  return toPage(all.map(toPublicProduct), total, page, limit);
}

// Versión normal: lee desde la conexión global.
async function getProductWithTree(id: string): Promise<ProductEntity> {
  const product = await products().findOne({
    where: { id },
    relations: { variants: true, optionGroups: { options: true } },
  });
  if (!product) throw new NotFoundError("Producto no encontrado.");
  return product;
}

// Versión Tx: lee desde el manager de LA transacción que está corriendo.
async function getProductWithTreeTx(
  manager: EntityManager,
  id: string,
): Promise<ProductEntity> {
  const product = await manager.getRepository(ProductEntity).findOne({
    where: { id },
    relations: { variants: true, optionGroups: { options: true } },
  });
  if (!product) throw new NotFoundError("Producto no encontrado.");
  return product;
}

/**
 * Aplica un cambio de stock a UNA VARIANTE dentro de una transacción:
 * descuenta (o devuelve) el stock de la variante y, en el mismo paso,
 * mueve el stock total del producto en la misma cantidad (el total es
 * la suma de sus variantes) con su movimiento RESERVA/LIBERACION.
 *
 * Se recargan producto y variante frescos por id (sin relaciones):
 * `applyStockChange` guarda el producto, y guardarlo con el árbol
 * cargado re-guardaría variantes y grupos por cascada.
 */
// applyVariantStockChange = aplicar cambio de stock a una variante: mueve el stock de la variante y el total del producto juntos, con su movimiento.
export async function applyVariantStockChange(
  manager: EntityManager,
  productId: string,
  variantId: string,
  quantityDelta: number,
  type: StockMovementType,
  opts: {
    reason?: string | null;
    orderId?: string | null;
    createdByUserId?: string | null;
  } = {},
): Promise<ProductEntity> {
  const product = await manager
    .getRepository(ProductEntity)
    .findOneBy({ id: productId });
  if (!product) throw new NotFoundError("Producto no encontrado.");
  const variantRepo = manager.getRepository(ProductVariantEntity);
  const variant = await variantRepo.findOneBy({ id: variantId, productId });
  if (!variant) throw new NotFoundError("Variante no encontrada.");
  variant.stock += quantityDelta;
  if (variant.stock < 0) {
    throw new BadRequestError(
      `No hay suficiente stock de la variante (disponible: ${variant.stock - quantityDelta}).`,
    );
  }
  await variantRepo.save(variant);
  return applyStockChange(manager, product, quantityDelta, type, opts);
}
