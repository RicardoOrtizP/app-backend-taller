import { IsNull, type EntityManager, type SelectQueryBuilder } from "typeorm";
import { AppDataSource } from "../../../config/data-source.js";
import {
  BadRequestError,
  NotFoundError,
  ValidationError,
} from "../../../errors/http-errors.js";
import { pageSkip, toPage, type Page } from "../../../common/pagination.js";
import { recordCashIncomeIfOpen } from "../../cash/services/cash.service.js";
import type { CreateCreditPaymentDto } from "../dtos/create-credit-payment.dto.js";
import type {
  CreditSortBy,
  CreditSortOrder,
  ListCreditsQueryDto,
} from "../dtos/list-credits-query.dto.js";
import { resolveBankAccountForPayment } from "../../bank-accounts/bank-accounts.service.js";
import {
  CreditEntity,
  type CreditPublicStatus,
  type CreditStatus,
  type CreditStatusFilter,
} from "../entities/credit.entity.js";
import { CreditPaymentEntity } from "../entities/credit-payment.entity.js";
import { computeCreditDueDate, deriveCreditStatus } from "./credit-due.date.js";
import { CreditInstallmentEntity } from "../entities/credit-installment.entity.js";
import { OrderEntity } from "../../orders/entities/order.entity.js";
import {
  dateRangeBounds,
  type DateRangeBounds,
} from "../../../common/utils/date-range.js";
// El helper puro de vencimiento también sale por aquí, junto al
// servicio que lo usa (la definición vive en credit-due-date.ts).
export { computeCreditDueDate, deriveCreditStatus };

export interface PublicCreditPayment {
  id: string;
  amountCents: number;
  method: string;
  bankAccountId: string | null;
  bankAccountLabel: string | null;
  paidAt: Date;
  note: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

/**
 * Crédito público: UN monto con UN vencimiento, sin parcialidades.
 * `status` es el derivado (AL_CORRIENTE | VENCIDO | SALDADO);
 * `pendingCents` y `nextDueDate` quedan como alias de
 * `remainingCents` y `dueDate` (este último, null al saldar) para
 * no romper a quien ya los consumía.
 */
export interface PublicCredit {
  id: string;
  orderId: string;
  orderFolio: string | null;
  customerId: string;
  customerName: string | null;
  customerPhone: string | null;
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  pendingCents: number;
  status: CreditPublicStatus;
  isOverdue: boolean;
  daysOverdue: number;
  weeks: number;
  dueDate: Date;
  nextDueDate: Date | null;
  payments?: PublicCreditPayment[];
  createdAt: Date;
  updatedAt: Date;
}

/** Resumen por cliente: lo que muestra la tabla de créditos. */
export interface PublicCreditByCustomer {
  customerId: string;
  customerName: string | null;
  customerPhone: string | null;
  totalCreditCents: number;
  paidCents: number;
  remainingCents: number;
  pendingCents: number;
  credits: PublicCredit[];
}

/** Un cliente del corte de créditos (solo créditos con saldo). */
export interface PublicCreditCorteCliente {
  customer: { id: string; name: string | null; phone: string | null };
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  overdueCents: number;
  credits: PublicCredit[];
}

/**
 * Corte de créditos (`GET /api/credits/corte`): resumen general y
 * saldo por cliente, vencidos primero. Es el contrato exacto que
 * consume el panel (y el WhatsApp de estado/aviso de vencido).
 */
export interface PublicCreditsCorte {
  resumen: {
    totalPorCobrarCents: number;
    alCorrienteCents: number;
    vencidoCents: number;
    clientesConSaldo: number;
    creditosVencidos: number;
  };
  clientes: PublicCreditCorteCliente[];
}

function toPublicPayment(p: CreditPaymentEntity): PublicCreditPayment {
  return {
    id: p.id,
    amountCents: p.amountCents,
    method: p.method,
    bankAccountId: p.bankAccountId ?? null,
    bankAccountLabel: p.bankAccountLabel ?? null,
    paidAt: p.paidAt,
    note: null, // p.note,
    createdByUserId: p.createdByUserId,
    createdAt: p.createdAt,
  };
}

// toPublicCredit = convertirCreditoAPublico: arma la forma que ve
// el panel, con el estado derivado al momento de leer. El dueDate
// ya viene rellenado por el backfill; si aun así viniera null
// (red de seguridad), se calcula de createdAt + weeks sin guardar.
export function toPublicCredit(
  credit: CreditEntity,
  opts: { payments?: boolean } = {},
  now: Date = new Date(),
): PublicCredit {
  const dueDate =
    credit.dueDate ?? computeCreditDueDate(credit.createdAt, credit.weeks);
  const derived = deriveCreditStatus(
    { totalCents: credit.totalCents, paidCents: credit.paidCents, dueDate },
    now,
  );
  return {
    id: credit.id,
    orderId: credit.orderId,
    orderFolio: credit.order?.folio ?? null,
    customerId: credit.customerId,
    customerName: credit.customer?.name ?? null,
    customerPhone: credit.customer?.phone ?? null,
    totalCents: credit.totalCents,
    paidCents: credit.paidCents,
    remainingCents: derived.remainingCents,
    pendingCents: derived.remainingCents,
    status: derived.status,
    isOverdue: derived.isOverdue,
    daysOverdue: derived.daysOverdue,
    weeks: credit.weeks,
    dueDate,
    nextDueDate: derived.remainingCents > 0 ? dueDate : null,
    ...(opts.payments
      ? {
          payments: [...(credit.payments ?? [])]
            .sort(
              (a, b) =>
                new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime(),
            )
            .map(toPublicPayment),
        }
      : {}),
    createdAt: credit.createdAt,
    updatedAt: credit.updatedAt,
  };
}

function credits() {
  return AppDataSource.getRepository(CreditEntity);
}

// internalStatusFor = estadoInternoPara: el estado GUARDADO que
// corresponde a los montos (PENDIENTE sin abonos, PARCIAL con
// abonos y saldo, SALDADO sin saldo). Solo es interno: el público
// se deriva con deriveCreditStatus.
function internalStatusFor(
  totalCents: number,
  paidCents: number,
): CreditStatus {
  if (paidCents >= totalCents) return "SALDADO";
  return paidCents > 0 ? "PARCIAL" : "PENDIENTE";
}

/**
 * Backfill perezoso del vencimiento de UN crédito viejo: si
 * `dueDate` es null, se toma la fecha de su ÚLTIMA parcialidad
 * histórica; si no tiene parcialidades, se calcula de
 * `createdAt + weeks`. Se persiste (con su espejo `nextDueDate`)
 * sin tocar total, pagado ni historial. Con dueDate ya puesto no
 * hace nada. El guardado es PARCIAL (solo id + fechas): guardar la
 * entidad completa con relaciones cargadas desvincularía pagos.
 */
// ensureCreditDueDate = asegurarFechaVencimientoCredito: rellena y persiste el dueDate de un crédito viejo que aún no lo tiene.
export async function ensureCreditDueDate(
  manager: EntityManager,
  credit: CreditEntity,
): Promise<CreditEntity> {
  if (credit.dueDate) return credit;
  const lastInstallment = await manager
    .getRepository(CreditInstallmentEntity)
    .findOne({
      where: { creditId: credit.id },
      order: { dueDate: "DESC" },
    });
  const dueDate =
    lastInstallment?.dueDate ??
    computeCreditDueDate(credit.createdAt, credit.weeks);
  const remainingCents = Math.max(0, credit.totalCents - credit.paidCents);
  credit.dueDate = dueDate;
  credit.nextDueDate = remainingCents > 0 ? dueDate : null;
  await manager.getRepository(CreditEntity).save({
    id: credit.id,
    dueDate: credit.dueDate,
    nextDueDate: credit.nextDueDate,
  });
  return credit;
}

// ensureAllCreditDueDates = asegurarFechasVencimientoCreditos:
// backfill de TODOS los créditos viejos sin dueDate. Lo corren el
// listado, el corte y el dashboard antes de filtrar/sumar por
// vencimiento, para que un crédito legado no quede fuera del
// filtro VENCIDO ni del monto vencido por no tener fecha aún.
export async function ensureAllCreditDueDates(
  manager: EntityManager = AppDataSource.manager,
): Promise<void> {
  const legacy = await manager.getRepository(CreditEntity).find({
    where: { dueDate: IsNull() },
  });
  for (const credit of legacy) {
    await ensureCreditDueDate(manager, credit);
  }
}

async function getCreditOr404(id: string): Promise<CreditEntity> {
  const credit = await credits().findOne({
    where: { id },
    relations: { order: true, customer: true, payments: true },
  });
  if (!credit) throw new NotFoundError("Crédito no encontrado.");
  // Obtener también dispara el backfill del vencimiento legado.
  return ensureCreditDueDate(AppDataSource.manager, credit);
}

/**
 * Crea el crédito de un pedido a crédito en la transacción del
 * pedido (`manager`): un solo monto (`total − anticipo`) con un
 * solo vencimiento (`computeCreditDueDate` desde la creación del
 * pedido y las semanas elegidas). Sin parcialidades. Si el monto
 * es 0 (todo anticipado), igual se crea, ya SALDADO, con su
 * vencimiento calculado.
 */
// createCreditForOrder = crearCreditoDelPedido: crea el crédito de un solo monto y un solo vencimiento en la misma transacción del pedido.
export async function createCreditForOrder(
  manager: EntityManager,
  order: OrderEntity,
  weeks = 1,
): Promise<CreditEntity> {
  const totalCents = Math.max(0, order.totalCents - order.depositCents);
  const dueDate = computeCreditDueDate(order.createdAt ?? new Date(), weeks);
  const creditRepo = manager.getRepository(CreditEntity);
  return creditRepo.save(
    creditRepo.create({
      orderId: order.id,
      customerId: order.customerId,
      totalCents,
      paidCents: 0,
      pendingCents: totalCents,
      status: internalStatusFor(totalCents, 0),
      weeks,
      dueDate,
      // Legado sin uso: la columna se conserva, en 0 en lo nuevo.
      weeklyAmountCents: 0,
      nextDueDate: totalCents > 0 ? dueDate : null,
    }),
  );
}

/**
 * Ajusta el crédito cuando cambia el total del pedido (al editarlo
 * o cotizarlo): `totalCents` pasa a ser el nuevo total − anticipo
 * y el saldo se recalcula contra lo ya pagado. El vencimiento NO
 * se toca (editar no permite cambiar las semanas: el DTO de
 * edición ni las recibe) y el historial de abonos queda intacto.
 * Si el crédito era legado sin dueDate, primero corre su backfill
 * para conservar su vencimiento original. Sin crédito para el
 * pedido, no hace nada.
 */
// adjustCreditForOrder = ajustarCreditoDelPedido: actualiza el monto del crédito al nuevo total del pedido, sin tocar su vencimiento ni su historial.
export async function adjustCreditForOrder(
  manager: EntityManager,
  order: OrderEntity,
): Promise<CreditEntity | null> {
  const creditRepo = manager.getRepository(CreditEntity);
  const credit = await creditRepo.findOne({ where: { orderId: order.id } });
  if (!credit) return null;
  await ensureCreditDueDate(manager, credit);

  const newCreditTotal = Math.max(0, order.totalCents - order.depositCents);
  const newPending = Math.max(0, newCreditTotal - credit.paidCents);
  // Guardado PARCIAL (solo los campos que cambian), como en payCredit.
  await creditRepo.save({
    id: credit.id,
    totalCents: newCreditTotal,
    pendingCents: newPending,
    status: internalStatusFor(newCreditTotal, credit.paidCents),
    nextDueDate: newPending > 0 ? credit.dueDate : null,
  });

  return creditRepo.findOne({ where: { id: credit.id } });
}

// applyCreditStatusFilter = aplicarFiltroEstadoCredito: traduce el
// filtro ?status= a SQL. Los derivados se calculan con montos y
// vencimiento (el backfill ya corrió, dueDate no es null); los
// viejos PENDIENTE/PARCIAL filtran por la columna interna.
function applyCreditStatusFilter(
  qb: SelectQueryBuilder<CreditEntity>,
  status: CreditStatusFilter | undefined,
  now: Date,
): void {
  if (!status) return;
  if (status === "SALDADO") {
    qb.andWhere("credit.paidCents >= credit.totalCents");
  } else if (status === "VENCIDO") {
    qb.andWhere("credit.paidCents < credit.totalCents");
    qb.andWhere("credit.dueDate < :creditNow", { creditNow: now });
  } else if (status === "AL_CORRIENTE") {
    qb.andWhere("credit.paidCents < credit.totalCents");
    qb.andWhere("(credit.dueDate IS NULL OR credit.dueDate >= :creditNow)", {
      creditNow: now,
    });
  } else {
    qb.andWhere("credit.status = :creditStatus", { creditStatus: status });
  }
}

// listCredits = listarCreditos: créditos paginados, agrupados por cliente, con sus totales de crédito, pagado y saldo.
/*export async function listCredits(
  query: ListCreditsQueryDto,
): Promise<Page<PublicCreditByCustomer>> {
  const { page, limit, status, search } = query;
  const now = new Date();
  // Listar dispara el backfill: sin fecha, un legado no entraría
  // bien al filtro por estado derivado.
  await ensureAllCreditDueDates();
  const qb = credits()
    .createQueryBuilder("credit")
    .leftJoinAndSelect("credit.order", "order")
    .leftJoinAndSelect("credit.customer", "customer");
  applyCreditStatusFilter(qb, status, now);
  if (search) {
    const term = `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`;
    qb.andWhere(
      "(customer.name ILIKE :term OR customer.phone ILIKE :term OR order.folio ILIKE :term)",
      { term },
    );
  }
  qb.orderBy("credit.createdAt", "DESC").addOrderBy("credit.id", "ASC");
  const [all, total] = await qb
    .skip(pageSkip(page, limit))
    .take(limit)
    .getManyAndCount();

  // Agrupado por cliente: un cliente puede tener varios pedidos a crédito.
  const byCustomer = new Map<string, PublicCreditByCustomer>();
  for (const credit of all) {
    const pub = toPublicCredit(credit, {}, now);
    const key = credit.customerId;
    const group = byCustomer.get(key) ?? {
      customerId: key,
      customerName: credit.customer?.name ?? null,
      customerPhone: credit.customer?.phone ?? null,
      totalCreditCents: 0,
      paidCents: 0,
      remainingCents: 0,
      pendingCents: 0,
      credits: [],
    };
    group.totalCreditCents += pub.totalCents;
    group.paidCents += pub.paidCents;
    group.remainingCents += pub.remainingCents;
    group.pendingCents += pub.pendingCents;
    group.credits.push(pub);
    byCustomer.set(key, group);
  }
  // El total de la página es de créditos; el agrupado se hace sobre
  // la página pedida (el panel pagina créditos, no clientes).
  return toPage([...byCustomer.values()], total, page, limit);
}*/

// listCreditsByCustomer = listarCreditosAgrupadosPorCliente: pagina CLIENTES (no créditos).
// A diferencia de listCredits (que pagina créditos y agrupa la página pedida, por lo que un
// cliente con más créditos que el límite se parte en varias páginas con totales parciales),
// aquí cada grupo trae TODOS los créditos del cliente y sus totales reales: un cliente con
// 25 créditos sale en una sola página con sus 25 créditos y su total completo.
// El `total` del sobre es la cantidad de CLIENTES (no de créditos).
// Los filtros (estatus derivado y búsqueda) se aplican a los créditos antes de agrupar: un
// grupo solo suma los créditos que pasan el filtro (p. ej. con estatus SALDADO, el grupo
// trae solo sus créditos saldados; con búsqueda por folio, solo el crédito de ese folio).
/*export async function listCreditsByCustomer(
  query: ListCreditsQueryDto,
): Promise<Page<PublicCreditByCustomer>> {
  const { page, limit, status, search } = query;
  const now = new Date();
  await ensureAllCreditDueDates();
  const term = search
    ? `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`
    : undefined;

  // applyCreditFilters = aplicarFiltrosDeCreditos: estatus derivado
  // y búsqueda (nombre/teléfono del cliente o folio del pedido)
  // sobre el query builder que se le pase.
  const applyCreditFilters = (qb: SelectQueryBuilder<CreditEntity>): void => {
    applyCreditStatusFilter(qb, status, now);
    if (term) {
      qb.andWhere(
        "(customer.name ILIKE :term OR customer.phone ILIKE :term OR order.folio ILIKE :term)",
        { term },
      );
    }
  };

  // Consulta base con los filtros: se clona para cada paso, así los tres
  // usan exactamente los mismos filtros.
  const base = credits()
    .createQueryBuilder("credit")
    .leftJoin("credit.customer", "customer")
    .leftJoin("credit.order", "order");
  applyCreditFilters(base);

  // Paso 1: los clientes de la página, ordenados por su crédito más
  // reciente (MAX(createdAt) DESC). Un cliente = una fila.
  // El alias va entrecomillado ("lastCreditAt"): sin comillas, el motor
  // lo pasa a minúsculas y ya no encuentra la columna del SELECT.
  const customerRows = await base
    .clone()
    .select("credit.customerId", "customerId")
    .addSelect("MAX(credit.createdAt)", "lastCreditAt")
    .groupBy("credit.customerId")
    .orderBy('"lastCreditAt"', "DESC")
    .offset(pageSkip(page, limit))
    .limit(limit)
    .getRawMany<{ customerId: string; lastCreditAt: Date }>();

  // Total de clientes (para el paginador): mismo filtro, sin paginar.
  const totalRows = await base
    .clone()
    .select("credit.customerId", "customerId")
    .groupBy("credit.customerId")
    .getRawMany();
  const totalCustomers = totalRows.length;

  const customerIds = customerRows.map((r) => r.customerId);
  if (customerIds.length === 0) return toPage([], totalCustomers, page, limit);

  // Paso 2: TODOS los créditos (con los filtros) de esos clientes,
  // con su pedido y su cliente para armar la forma pública.
  const qb = credits()
    .createQueryBuilder("credit")
    .leftJoinAndSelect("credit.order", "order")
    .leftJoinAndSelect("credit.customer", "customer")
    .where("credit.customerId IN (:...customerIds)", { customerIds });
  applyCreditFilters(qb);
  qb.orderBy("credit.createdAt", "DESC").addOrderBy("credit.id", "ASC");
  const all = await qb.getMany();

  // Agrupado por cliente, en el orden de la página (crédito más reciente
  // primero): cada grupo queda completo, con sus totales reales.
  const byCustomer = new Map<string, PublicCreditByCustomer>();
  for (const id of customerIds) {
    byCustomer.set(id, {
      customerId: id,
      customerName: null,
      customerPhone: null,
      totalCreditCents: 0,
      paidCents: 0,
      remainingCents: 0,
      pendingCents: 0,
      credits: [],
    });
  }
  for (const credit of all) {
    const pub = toPublicCredit(credit, {}, now);
    const group = byCustomer.get(credit.customerId);
    if (!group) continue;
    if (group.customerName === null) {
      group.customerName = credit.customer?.name ?? null;
      group.customerPhone = credit.customer?.phone ?? null;
    }
    group.totalCreditCents += pub.totalCents;
    group.paidCents += pub.paidCents;
    group.remainingCents += pub.remainingCents;
    group.pendingCents += pub.pendingCents;
    group.credits.push(pub);
  }
  return toPage([...byCustomer.values()], totalCustomers, page, limit);
}*/

// getCreditById = obtenerCreditoPorId: devuelve un crédito con su historial de abonos, o 404.
export async function getCreditById(id: string): Promise<PublicCredit> {
  return toPublicCredit(await getCreditOr404(id), { payments: true });
}

/**
 * Corte de créditos: foto de quién debe cuánto, para el corte de
 * sábado y el WhatsApp a cada cliente. Solo créditos con saldo
 * (> 0); los saldados no salen. Clientes ordenados con los
 * vencidos primero: mayor `overdueCents` primero; desempate por
 * mayor saldo total, luego nombre (A→Z) y al final id, para que
 * el orden sea estable. Los créditos de cada cliente van por
 * vencimiento más próximo primero (desempate: creación, luego id).
 */
// getCreditsCorte = obtenerCorteCreditos: resumen por cobrar (al corriente vs vencido) y saldo agrupado por cliente, vencidos primero.
export async function getCreditsCorte(): Promise<PublicCreditsCorte> {
  const now = new Date();
  // El corte también dispara el backfill de los legados.
  await ensureAllCreditDueDates();
  const open = await credits()
    .createQueryBuilder("credit")
    .leftJoinAndSelect("credit.order", "order")
    .leftJoinAndSelect("credit.customer", "customer")
    .where("credit.paidCents < credit.totalCents")
    .getMany();

  const byCustomer = new Map<string, PublicCreditCorteCliente>();
  let totalPorCobrarCents = 0;
  let vencidoCents = 0;
  let creditosVencidos = 0;
  for (const credit of open) {
    const pub = toPublicCredit(credit, {}, now);
    if (pub.remainingCents <= 0) continue;
    totalPorCobrarCents += pub.remainingCents;
    if (pub.isOverdue) {
      vencidoCents += pub.remainingCents;
      creditosVencidos += 1;
    }
    const group = byCustomer.get(credit.customerId) ?? {
      customer: {
        id: credit.customerId,
        name: credit.customer?.name ?? null,
        phone: credit.customer?.phone ?? null,
      },
      totalCents: 0,
      paidCents: 0,
      remainingCents: 0,
      overdueCents: 0,
      credits: [],
    };
    group.totalCents += pub.totalCents;
    group.paidCents += pub.paidCents;
    group.remainingCents += pub.remainingCents;
    if (pub.isOverdue) group.overdueCents += pub.remainingCents;
    group.credits.push(pub);
    byCustomer.set(credit.customerId, group);
  }

  const clientes = [...byCustomer.values()];
  for (const cliente of clientes) {
    cliente.credits.sort(
      (a, b) =>
        new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime() ||
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
        a.id.localeCompare(b.id),
    );
  }
  clientes.sort(
    (a, b) =>
      b.overdueCents - a.overdueCents ||
      b.remainingCents - a.remainingCents ||
      (a.customer.name ?? "").localeCompare(b.customer.name ?? "") ||
      a.customer.id.localeCompare(b.customer.id),
  );

  return {
    resumen: {
      totalPorCobrarCents,
      alCorrienteCents: totalPorCobrarCents - vencidoCents,
      vencidoCents,
      clientesConSaldo: clientes.length,
      creditosVencidos,
    },
    clientes,
  };
}

// decreaseOrderBalance = bajarSaldoDelPedido: descuenta el abono del saldo
// pendiente del pedido (balanceCents). Nunca baja de 0: un abono no puede
// dejar saldo negativo aunque el crédito ya esté saldado.
async function decreaseOrderBalance(
  manager: EntityManager,
  orderId: string,
  amountCents: number,
): Promise<void> {
  const orderRepo = manager.getRepository(OrderEntity);
  const order = await orderRepo.findOneBy({ id: orderId });
  if (!order) return;
  order.balanceCents = Math.max(0, order.balanceCents - amountCents);
  await orderRepo.save(order);
}

/**
 * Registrar un abono libre al crédito: cualquier monto > 0 con
 * tope en el saldo restante (422 si excede; 400 si ya está
 * saldado), sin reparto a parcialidades. Valida la coherencia
 * método + cuenta destino: TRANSFERENCIA/DEPOSITO exigen una
 * cuenta activa existente y EFECTIVO no lleva cuenta (422 con
 * `bankAccountId`). Con cualquier método, si hay caja ABIERTA crea
 * el INGRESO en caja automáticamente con su método y su cuenta
 * (el de banco queda registrado sin inflar el efectivo esperado);
 * si no hay caja abierta, el pago se registra igual y la
 * respuesta lleva `cashSessionMissing: true`. También baja el
 * `balanceCents` del pedido y conserva el historial CreditPayment.
 */
// payCredit = pagarCredito: registra un abono libre con su cuenta destino y crea el ingreso en caja con su método.
export async function payCredit(
  id: string,
  dto: CreateCreditPaymentDto,
  userId: string,
): Promise<PublicCredit & { cashSessionMissing?: boolean }> {
  let cashSessionMissing = false;
  const updated = await AppDataSource.transaction(async (manager) => {
    const creditRepo = manager.getRepository(CreditEntity);
    const credit = await creditRepo.findOne({
      where: { id },
      relations: { order: true, customer: true, payments: true },
    });
    if (!credit) throw new NotFoundError("Crédito no encontrado.");
    // Pagar también dispara el backfill del vencimiento legado,
    // dentro de la misma transacción que el abono.
    await ensureCreditDueDate(manager, credit);
    const remainingCents = Math.max(0, credit.totalCents - credit.paidCents);
    if (remainingCents === 0) {
      throw new BadRequestError("Este crédito ya está saldado.");
    }
    if (dto.amountCents > remainingCents) {
      throw new ValidationError("Revisa los datos del formulario.", {
        amountCents: `El abono no puede ser mayor que el saldo pendiente (${remainingCents} centavos).`,
      });
    }

    // 1º coherencia método + cuenta destino (cuenta activa
    // obligatoria en banco, prohibida en efectivo) y su etiqueta foto.
    const bankAccount = await resolveBankAccountForPayment(
      manager,
      dto.method,
      dto.bankAccountId,
    );

    // 2º se guarda el pago: es el comprobante del abono y enlaza con caja si aplica.
    const paymentRepo = manager.getRepository(CreditPaymentEntity);
    const payment = await paymentRepo.save(
      paymentRepo.create({
        creditId: credit.id,
        amountCents: dto.amountCents,
        method: dto.method,
        bankAccountId: bankAccount.bankAccountId,
        bankAccountLabel: bankAccount.bankAccountLabel,
        paidAt: new Date(),
        note: dto.note ?? null,
        createdByUserId: userId,
      }),
    );

    // 3º se actualizan los totales del crédito. Guardado PARCIAL
    // (solo el id y los campos que cambian): guardar la entidad
    // completa con sus relaciones cargadas haría que TypeORM
    // desvinculara los pagos que no están en el array cargado.
    credit.paidCents += dto.amountCents;
    credit.pendingCents = Math.max(0, credit.totalCents - credit.paidCents);
    credit.status = internalStatusFor(credit.totalCents, credit.paidCents);
    credit.nextDueDate = credit.pendingCents > 0 ? credit.dueDate : null;
    await creditRepo.save({
      id: credit.id,
      paidCents: credit.paidCents,
      pendingCents: credit.pendingCents,
      status: credit.status,
      nextDueDate: credit.nextDueDate,
    });

    // 4º el saldo del pedido baja en la misma cantidad que el abono.
    await decreaseOrderBalance(manager, credit.orderId, dto.amountCents);

    // 5º con cualquier método, si hay caja abierta el ingreso entra
    // a caja solo, con su método y su cuenta: en efectivo suma al
    // esperado y de banco queda registrado sin inflar la gaveta
    // (computeExpectedCents ignora el banco). Si no hay caja, el
    // pago queda registrado igual y se avisa con el flag.
    const recorded = await recordCashIncomeIfOpen(manager, {
      concept: `Abono a crédito — pedido ${credit.order?.folio ?? credit.orderId}`,
      amountCents: dto.amountCents,
      paymentMethod: dto.method,
      orderId: credit.orderId,
      creditPaymentId: payment.id,
      bankAccountId: bankAccount.bankAccountId,
      bankAccountLabel: bankAccount.bankAccountLabel,
      createdByUserId: userId,
    });
    cashSessionMissing = !recorded;
    return credit.id;
  });
  const result = await getCreditOr404(updated);
  return {
    ...toPublicCredit(result, { payments: true }),
    ...(cashSessionMissing ? { cashSessionMissing: true } : {}),
  };
}

/*------------------------------------------------------------------------------------------------------*/

interface ResolvedCreditListQuery {
  sortBy: CreditSortBy;
  sortOrder: CreditSortOrder;
  range: DateRangeBounds;
}

function resolveCreditListQuery(
  query: ListCreditsQueryDto,
): ResolvedCreditListQuery {
  const { from, to } = query;
  if (from && to && from > to) {
    throw new BadRequestError(
      "La fecha inicial no puede ser mayor que la fecha final.",
    );
  }
  const sortBy = query.sortBy ?? "createdAt";
  const sortOrder =
    query.sortOrder ?? (sortBy === "customerName" ? "ASC" : "DESC");
  return { sortBy, sortOrder, range: dateRangeBounds(from, to) };
}

/**
 * Filtros compartidos de `listCredits` y `listCreditsByCustomer`:
 * estado derivado, búsqueda (nombre/teléfono del cliente o folio
 * del pedido) y rango de fechas sobre la CREACIÓN del crédito.
 * Todos se aplican a los créditos ANTES de paginar/agrupar, así
 * los totales de cada grupo suman solo los créditos que pasan el
 * filtro. El query builder debe traer los alias `credit`,
 * `customer` y `order`.
 */
// applyCreditListFilters = aplicarFiltrosListadoCreditos: estado, búsqueda y rango de fechas sobre el query builder.
function applyCreditListFilters(
  qb: SelectQueryBuilder<CreditEntity>,
  query: ListCreditsQueryDto,
  range: DateRangeBounds,
  now: Date,
): void {
  applyCreditStatusFilter(qb, query.status, now);
  if (query.search) {
    const term = `%${query.search.trim().replace(/[%_\\]/g, "\\$&")}%`;
    qb.andWhere(
      "(customer.name ILIKE :term OR customer.phone ILIKE :term OR order.folio ILIKE :term)",
      { term },
    );
  }
  if (range.start)
    qb.andWhere("credit.createdAt >= :creditFrom", { creditFrom: range.start });
  if (range.endExclusive) {
    qb.andWhere("credit.createdAt < :creditToExclusive", {
      creditToExclusive: range.endExclusive,
    });
  }
}

export async function listCredits(
  query: ListCreditsQueryDto,
): Promise<Page<PublicCreditByCustomer>> {
  const { page, limit } = query;
  // Primero se resuelve el orden/rango: un rango invertido es 400
  // sin tocar la BD (ni disparar el backfill).
  const { sortBy, sortOrder, range } = resolveCreditListQuery(query);
  const now = new Date();
  // Listar dispara el backfill: sin fecha, un legado no entraría
  // bien al filtro por estado derivado.
  await ensureAllCreditDueDates();

  // Consulta base con los filtros: se clona para contar y para
  // paginar ids, así ambos usan exactamente los mismos filtros.
  const base = credits()
    .createQueryBuilder("credit")
    .leftJoin("credit.customer", "customer")
    .leftJoin("credit.order", "order");
  applyCreditListFilters(base, query, range, now);

  // Total de créditos que pasan el filtro (sin paginar).
  const total = await base.clone().getCount();

  // Paso 1: los ids de la página, ya filtrados y ordenados.
  // Paginar ids primero (y no `take` sobre el JOIN con entidades)
  // es la lección de listOrders: con relaciones que multiplican
  // filas, el límite recorta filas del JOIN y la página sale corta.
  // Aquí cliente/pedido son ManyToOne, pero el patrón es el mismo
  // y el orden por nombre del cliente queda aplicado ANTES de
  // paginar, que es lo que el panel espera.
  // Orden: por fecha, `createdAt` en la dirección pedida; por
  // cliente, nombre en la dirección pedida y, dentro del mismo
  // cliente, su crédito más reciente primero (como siempre).
  // Desempate final por id para que la paginación sea estable.
  const idQb = base.clone().select("credit.id", "id");
  if (sortBy === "customerName") {
    idQb
      .orderBy("customer.name", sortOrder)
      .addOrderBy("credit.createdAt", "DESC")
      .addOrderBy("credit.id", "ASC");
  } else {
    idQb.orderBy("credit.createdAt", sortOrder).addOrderBy("credit.id", "ASC");
  }
  const idRows = await idQb
    .offset(pageSkip(page, limit))
    .limit(limit)
    .getRawMany<{ id: string }>();
  const creditIds = idRows.map((r) => r.id);
  if (creditIds.length === 0) return toPage([], total, page, limit);

  // Paso 2: esos créditos con su pedido y su cliente. El `IN` no
  // conserva el orden de la página: se reordena en memoria por la
  // posición del id en el paso 1.
  const found = await credits()
    .createQueryBuilder("credit")
    .leftJoinAndSelect("credit.order", "order")
    .leftJoinAndSelect("credit.customer", "customer")
    .where("credit.id IN (:...creditIds)", { creditIds })
    .getMany();
  const positionById = new Map(creditIds.map((id, index) => [id, index]));
  const all = found.sort(
    (a, b) => (positionById.get(a.id) ?? 0) - (positionById.get(b.id) ?? 0),
  );

  // Agrupado por cliente: un cliente puede tener varios pedidos a crédito.
  const byCustomer = new Map<string, PublicCreditByCustomer>();
  for (const credit of all) {
    const pub = toPublicCredit(credit, {}, now);
    const key = credit.customerId;
    const group = byCustomer.get(key) ?? {
      customerId: key,
      customerName: credit.customer?.name ?? null,
      customerPhone: credit.customer?.phone ?? null,
      totalCreditCents: 0,
      paidCents: 0,
      remainingCents: 0,
      pendingCents: 0,
      credits: [],
    };
    group.totalCreditCents += pub.totalCents;
    group.paidCents += pub.paidCents;
    group.remainingCents += pub.remainingCents;
    group.pendingCents += pub.pendingCents;
    group.credits.push(pub);
    byCustomer.set(key, group);
  }
  // El total de la página es de créditos; el agrupado se hace sobre
  // la página pedida (el panel pagina créditos, no clientes).
  return toPage([...byCustomer.values()], total, page, limit);
}

export async function listCreditsByCustomer(
  query: ListCreditsQueryDto,
): Promise<Page<PublicCreditByCustomer>> {
  const { page, limit } = query;
  // Primero se resuelve el orden/rango: un rango invertido es 400
  // sin tocar la BD (ni disparar el backfill).
  const { sortBy, sortOrder, range } = resolveCreditListQuery(query);
  const now = new Date();
  await ensureAllCreditDueDates();

  // Consulta base con los filtros: se clona para cada paso, así los tres
  // usan exactamente los mismos filtros.
  const base = credits()
    .createQueryBuilder("credit")
    .leftJoin("credit.customer", "customer")
    .leftJoin("credit.order", "order");
  applyCreditListFilters(base, query, range, now);

  // Paso 1: los clientes de la página, ya ordenados como grupos.
  // Un cliente = una fila (GROUP BY), así offset/limit pagina
  // clientes y no filas de un JOIN. Los alias van entrecomillados
  // ("groupCreditAt"): sin comillas, el motor los pasa a
  // minúsculas y ya no encuentra la columna del SELECT.
  const customerQb = base.clone().select("credit.customerId", "customerId");
  if (sortBy === "customerName") {
    customerQb
      .addSelect("customer.name", "customerName")
      .groupBy("credit.customerId")
      .addGroupBy("customer.name")
      .orderBy('"customerName"', sortOrder)
      .addOrderBy("credit.customerId", "ASC");
  } else {
    // DESC mira el crédito más reciente del grupo (MAX) y ASC el
    // más antiguo (MIN): el grupo se ubica por su crédito extremo
    // en la dirección pedida.
    const aggregate =
      sortOrder === "DESC" ? "MAX(credit.createdAt)" : "MIN(credit.createdAt)";
    customerQb
      .addSelect(aggregate, "groupCreditAt")
      .groupBy("credit.customerId")
      .orderBy('"groupCreditAt"', sortOrder)
      .addOrderBy("credit.customerId", "ASC");
  }
  const customerRows = await customerQb
    .offset(pageSkip(page, limit))
    .limit(limit)
    .getRawMany<{ customerId: string }>();

  // Total de clientes (para el paginador): mismo filtro, sin paginar.
  const totalRows = await base
    .clone()
    .select("credit.customerId", "customerId")
    .groupBy("credit.customerId")
    .getRawMany();
  const totalCustomers = totalRows.length;

  const customerIds = customerRows.map((r) => r.customerId);
  if (customerIds.length === 0) return toPage([], totalCustomers, page, limit);

  // Paso 2: TODOS los créditos (con los filtros) de esos clientes,
  // con su pedido y su cliente para armar la forma pública.
  const qb = credits()
    .createQueryBuilder("credit")
    .leftJoinAndSelect("credit.order", "order")
    .leftJoinAndSelect("credit.customer", "customer")
    .where("credit.customerId IN (:...customerIds)", { customerIds });
  applyCreditListFilters(qb, query, range, now);
  // Interior del grupo: siempre el crédito más reciente primero,
  // sea cual sea el orden de los grupos (ver arriba).
  qb.orderBy("credit.createdAt", "DESC").addOrderBy("credit.id", "ASC");
  const all = await qb.getMany();

  // Agrupado por cliente, en el orden de la página (el del paso 1):
  // cada grupo queda completo, con sus totales sobre los créditos
  // que pasan el filtro.
  const byCustomer = new Map<string, PublicCreditByCustomer>();
  for (const id of customerIds) {
    byCustomer.set(id, {
      customerId: id,
      customerName: null,
      customerPhone: null,
      totalCreditCents: 0,
      paidCents: 0,
      remainingCents: 0,
      pendingCents: 0,
      credits: [],
    });
  }
  for (const credit of all) {
    const pub = toPublicCredit(credit, {}, now);
    const group = byCustomer.get(credit.customerId);
    if (!group) continue;
    if (group.customerName === null) {
      group.customerName = credit.customer?.name ?? null;
      group.customerPhone = credit.customer?.phone ?? null;
    }
    group.totalCreditCents += pub.totalCents;
    group.paidCents += pub.paidCents;
    group.remainingCents += pub.remainingCents;
    group.pendingCents += pub.pendingCents;
    group.credits.push(pub);
  }
  return toPage([...byCustomer.values()], totalCustomers, page, limit);
}
