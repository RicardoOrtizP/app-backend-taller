// DashboardRevenueDay = ingresos de un día: fecha, pedidos creados ese

import { AppDataSource } from "../../config/data-source.js";
import { BadRequestError } from "../../errors/http-errors.js";
import { CashMovementEntity } from "../cash/entities/cash-movement.entity.js";
import {
  getOpenSession,
  getOpenSessionExpectedCents,
} from "../cash/services/cash.service.js";
import { CreditPaymentEntity } from "../credits/entities/credit-payment.entity.js";
import { CreditEntity } from "../credits/entities/credit.entity.js";
import { ensureAllCreditDueDates } from "../credits/services/credit.service.js";
import { CustomerEntity } from "../customers/entities/customer.entity.js";
import { OrderPaymentEntity } from "../orders/entities/order-payment.entity.js";
import { OrderRefundEntity } from "../orders/entities/order-refund.entity.js";
import { OrderEntity } from "../orders/entities/order.entity.js";
import {
  ORDER_STATUSES,
  type OrderStatus,
} from "../orders/types/order.types.js";
import type { DashboardQueryDto } from "./dashboard.dto.js";
// CollectedMethod = método de cobro: con qué entró (o salió) el
// dinero cobrado. Es el mismo vocabulario de métodos de abonos,
// pagos de crédito y devoluciones.
export type CollectedMethod = "EFECTIVO" | "TRANSFERENCIA" | "DEPOSITO";

// CollectedByMethodCents = cobrado por método: el reparto del
// "Cobrado" entre efectivo, transferencia y depósito. La suma de
// los tres SIEMPRE es el collectedCents del mismo ámbito (periodo o
// día), porque ambos se alimentan del mismo addCollected.
export interface CollectedByMethodCents {
  EFECTIVO: number;
  TRANSFERENCIA: number;
  DEPOSITO: number;
}

// DashboardPendingByStatus = pendientes por estatus: cuántos pedidos
// hay HOY en cada estatus activo (foto actual, sin filtro de
// periodo). Su suma es el pendingCount de los KPIs.
export interface DashboardPendingByStatus {
  PENDIENTE: number;
  EN_DISENO: number;
  CORTE_IMPRESION: number;
  ARMADO: number;
  LISTO_PARA_ENTREGA: number;
}

// DashboardRevenueDay = ingresos de un día: fecha, pedidos creados ese
// día (sin cancelados) y lo que suman, más lo que se cobró ese día.
export interface DashboardRevenueDay {
  date: string; // YYYY-MM-DD
  ordersCount: number;
  revenueCents: number;
  /** Dinero cobrado ese día (efectivo + transferencias + depósitos). */
  collectedCents: number;
  /** El mismo cobrado del día, repartido por método (suma = collectedCents). */
  collectedByMethodCents: CollectedByMethodCents;
}

// DashboardStatusCount = cuántos pedidos hay HOY en cada estatus
// (foto actual del taller, sin filtro de periodo).
export interface DashboardStatusCount {
  status: OrderStatus;
  count: number;
}
export type RefundsByMethodCents = CollectedByMethodCents;

// DashboardKpis = los números grandes del dashboard.
export interface DashboardKpis {
  /** Pedidos creados en el periodo, sin los cancelados. */
  ordersCount: number;
  /** Suma de los totales de esos pedidos (sin cancelados). */
  revenueCents: number;
  /**
   * Dinero cobrado en el periodo: lo que REALMENTE entró (efectivo en
   * caja + transferencias/depósitos de anticipos, abonos y saldos a
   * entrega), no lo vendido. Ver el cálculo en getDashboardStats.
   */
  collectedCents: number;
  /**
   * El mismo cobrado del periodo, repartido por método (suma =
   * collectedCents). El KPI "Efectivo recibido" es su EFECTIVO: lo
   * que entró en efectivo menos las devoluciones en efectivo del
   * periodo, fechado el día en que entró o salió el dinero.
   */
  collectedByMethodCents: CollectedByMethodCents;
  refundsByMethodCents: RefundsByMethodCents;
  /**
   * Saldo por cobrar de mostrador AHORA (foto actual, sin filtro de
   * periodo): suma de balanceCents de los pedidos no entregados ni
   * cancelados cuyo tipo de pago NO es CREDITO (ese saldo vive en
   * pendingCreditCents, no aquí, para no contarlo dos veces).
   */
  receivableCents: number;
  /** Pedidos entregados en el periodo (por fecha de entrega). */
  deliveredCount: number;
  /** Pedidos activos AHORA (pendiente, diseño, corte, armado, listo). */
  pendingCount: number;
  /** Pedidos cancelados en el periodo. */
  cancelledCount: number;
  /** Ticket promedio del periodo: ingresos / pedidos (0 si no hay). */
  averageTicketCents: number;
  /** Clientes nuevos en el periodo. */
  newCustomersCount: number;
  /** Saldo pendiente de todos los créditos no saldados. */
  pendingCreditCents: number;
  /** Créditos con saldo pendiente y vencimiento ya pasado. */
  overdueCreditsCount: number;
  /** Saldo pendiente de los créditos vencidos (subconjunto de pendingCreditCents). */
  overdueCreditCents: number;
  /** Efectivo esperado en la caja abierta; null si no hay caja abierta. */
  cashExpectedCents: number | null;
}

export interface DashboardStats {
  period: { from: string; to: string };
  kpis: DashboardKpis;
  revenueByDay: DashboardRevenueDay[];
  ordersByStatus: DashboardStatusCount[];
  /** Pedidos activos de hoy por estatus (foto actual, sin periodo). */
  pendingByStatus: DashboardPendingByStatus;
}

// Estatus activos: todo lo que no es ENTREGADO ni CANCELADO.
const ACTIVE_STATUSES: OrderStatus[] = [
  "PENDIENTE",
  "EN_DISENO",
  "CORTE_IMPRESION",
  "ARMADO",
  "LISTO_PARA_ENTREGA",
];

// emptyCollectedByMethod = cobrado por método en ceros: el reparto
// inicial de un día (o del periodo) antes de sumar movimientos. Se
// crea uno nuevo por renglón para no compartir el mismo objeto.
function emptyCollectedByMethod(): CollectedByMethodCents {
  return { EFECTIVO: 0, TRANSFERENCIA: 0, DEPOSITO: 0 };
}

// toLocalDateString = fecha local YYYY-MM-DD: las fechas se guardan
// en timestamptz (UTC) pero el taller trabaja en hora local (como en
// los sábados de los créditos). Sin esto, un pedido de las 23:00
// caería en el día siguiente.
function toLocalDateString(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

// parseDay = 'YYYY-MM-DD' a medianoche local.
function parseDay(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year!, month! - 1, day);
}

function orders() {
  return AppDataSource.getRepository(OrderEntity);
}

/**
 * Estadísticas del dashboard: KPIs del periodo + ingresos por día +
 * pedidos por estatus (foto actual).
 *
 * Las agrupaciones se hacen en memoria (no con DATE() ni GROUP BY de
 * SQL): el volumen de un taller es pequeño y así el cálculo es el
 * mismo en Postgres y en pg-mem (tests).
 */
// getDashboardStats = obtener estadísticas del dashboard.
export async function getDashboardStats(
  query: DashboardQueryDto,
): Promise<DashboardStats> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const defaultFrom = new Date(today);
  defaultFrom.setDate(defaultFrom.getDate() - 29);
  const fromDate = query.from ? parseDay(query.from) : defaultFrom;
  const toDate = query.to ? parseDay(query.to) : today;
  if (fromDate.getTime() > toDate.getTime()) {
    throw new BadRequestError(
      "La fecha inicial no puede ser mayor que la fecha final.",
    );
  }
  const start = fromDate;
  const endExclusive = new Date(toDate);
  endExclusive.setDate(endExclusive.getDate() + 1);

  // Pedidos del periodo (creados entre start y endExclusive).
  const inPeriod = await orders()
    .createQueryBuilder("order")
    .where("order.createdAt >= :start", { start })
    .andWhere("order.createdAt < :end", { end: endExclusive })
    .getMany();

  const valid = inPeriod.filter((o) => o.status !== "CANCELADO");
  const revenueCents = valid.reduce((acc, o) => acc + o.totalCents, 0);
  const deliveredCount = inPeriod.filter(
    (o) =>
      o.status === "ENTREGADO" &&
      o.deliveredAt &&
      o.deliveredAt >= start &&
      o.deliveredAt < endExclusive,
  ).length;
  const cancelledCount = inPeriod.filter(
    (o) => o.status === "CANCELADO",
  ).length;

  // Pedidos activos ahora (sin filtro de periodo).
  const pendingCount = await orders()
    .createQueryBuilder("order")
    .where("order.status IN (:...statuses)", { statuses: ACTIVE_STATUSES })
    .getCount();

  // Ingresos por día: un renglón por cada día del periodo, con 0
  // cuando no hubo pedidos (la gráfica no debe tener huecos).
  const revenueByDay: DashboardRevenueDay[] = [];
  for (let d = new Date(fromDate); d <= toDate; d.setDate(d.getDate() + 1)) {
    revenueByDay.push({
      date: toLocalDateString(d),
      ordersCount: 0,
      revenueCents: 0,
      collectedCents: 0,
      collectedByMethodCents: emptyCollectedByMethod(),
    });
  }
  const byDay = new Map(revenueByDay.map((row) => [row.date, row]));
  for (const order of valid) {
    const row = byDay.get(toLocalDateString(order.createdAt));
    if (!row) continue;
    row.ordersCount += 1;
    row.revenueCents += order.totalCents;
  }

  // Dinero cobrado en el periodo: lo que REALMENTE entró, no lo vendido.
  // Seis reglas, cada una fechada el día en que llegó (o salió) el
  // dinero (hora local); sin duplicar nada. El anticipo cuenta según
  // SU método (libre, puede diferir del paymentType); el saldo a la
  // entrega sigue según el tipo de pago, como siempre:
  //  1. INGRESOs de caja EN EFECTIVO (paymentMethod null o 'EFECTIVO'):
  //     anticipos, abonos, saldos a entrega, ingresos manuales — por
  //     fecha del movimiento. Los INGRESOs de banco (TRANSFERENCIA /
  //     DEPOSITO, p. ej. el anticipo de banco que createOrder también
  //     registra en caja o un abono/pago de crédito de banco) NO van
  //     aquí: ya se cuentan una sola vez en (2), (3) o (5), y
  //     contarlos aquí los duplicaría.
  //  2. Abonos a crédito por transferencia o depósito — por paidAt.
  //     Los abonos en efectivo ya están en (1) por el INGRESO
  //     enlazado al pago, así que aquí solo van los no-efectivo.
  //  3. Anticipos DE BANCO de pedidos creados en el periodo — por fecha
  //     de creación, con cualquier paymentType (EFECTIVO, TRANSFERENCIA
  //     o CREDITO): depositMethod TRANSFERENCIA/DEPOSITO. Más el legado
  //     sin depositMethod de pedidos TRANSFERENCIA o CRÉDITO (antes de
  //     la columna el anticipo de esos pedidos era de banco o no se
  //     registraba en caja, y esta regla era su único conteo). Un
  //     anticipo en EFECTIVO nunca entra aquí: ya está en (1) por su
  //     INGRESO. Cambio deliberado derivado del método libre del
  //     anticipo: esto corrige el doble conteo preexistente del
  //     anticipo en efectivo de un pedido a crédito (antes entraba por
  //     (1) y por (3), porque la regla miraba el paymentType y no el
  //     método real del anticipo). Incluye los pedidos CANCELADOS: el
  //     anticipo sí entró (igual que un anticipo en efectivo de un
  //     cancelado ya cuenta en (1), porque los movimientos de caja no
  //     se filtran por estado); si se devolvió, la regla (6) lo resta.
  //     Sin esto,
  //     cancelar + devolver restaría dos veces el anticipo.
  //  4. Saldos de pedidos TRANSFERENCIA entregados con el saldo
  //     confirmado en 0 (confirmTransfer) — por fecha de entrega; el
  //     monto es el total menos el anticipo menos los abonos a la
  //     orden (esos ya entraron por (1), (3) o (5)). Sin confirmar, el
  //     saldo sigue > 0 y no cuenta. (Los saldos en efectivo a entrega
  //     ya están en (1) por su INGRESO.)
  //  5. Abonos a la orden por transferencia o depósito — por fecha del
  //     abono. Los de efectivo ya están en (1) por su INGRESO de caja.
  //     Sin filtro por estado del pedido: si luego se cancela, el
  //     dinero entró igual y la devolución se resta en (6).
  //  6. Devoluciones al cancelar, TODOS los métodos — por fecha de la
  //     devolución, restando. El egreso en efectivo no entra en (1)
  //     porque (1) solo suma INGRESOs, así que restar aquí es la única
  //     vez que sale. Sin filtro por estado: la devolución es de un
  //     pedido cancelado por definición, y el dinero sí salió.
  // Cada regla además reparte su monto por MÉTODO (collectedByMethodCents
  // del día y del periodo): (1) EFECTIVO, (2) y (5) el método del
  // abono, (3) el depositMethod del anticipo, (4) TRANSFERENCIA y
  // (6) el método de la devolución restando en ese método. Como el
  // total y el reparto se suman en el mismo addCollected, el reparto
  // siempre suma el collectedCents, día por día y en el periodo.
  // La regla (6) además acumula la devolución en POSITIVO en
  // refundsByMethodCents (solo el periodo, sin desglose por día),
  // con el mismo método con el que resta: así el bruto que entró
  // por las reglas (1) a (5) cuadra método a método como
  // collectedByMethodCents + refundsByMethodCents.
  // Dos casos sin método guardado, resueltos sin inflar el efectivo:
  // el anticipo legado de la regla (3) sin depositMethod (pedido
  // TRANSFERENCIA o CREDITO de antes de la columna) va a
  // TRANSFERENCIA — era dinero de banco o no registrado en caja, y
  // el método exacto no se conoce — y una devolución sin método
  // (method null, que en la práctica no se inserta) resta en
  // EFECTIVO, el mismo defecto que un INGRESO de caja sin método.
  // addCollected = sumar cobrado: suma un monto (positivo si entró,
  // negativo si es devolución) al total y al método de su día local.
  // Devuelve si el día cayó dentro del periodo (y por tanto el monto
  // sí se sumó), para que la regla (6) acumule en
  // refundsByMethodCents solo las devoluciones que restaron.
  const addCollected = (
    day: Date,
    amountCents: number,
    method: CollectedMethod,
  ): boolean => {
    const row = byDay.get(toLocalDateString(day));
    if (!row) return false;
    row.collectedCents += amountCents;
    row.collectedByMethodCents[method] += amountCents;
    return true;
  };
  const cashIncomes = await AppDataSource.getRepository(CashMovementEntity)
    .createQueryBuilder("movement")
    .where("movement.type = :type", { type: "INGRESO" })
    .andWhere(
      "(movement.paymentMethod IS NULL OR movement.paymentMethod = :cashMethod)",
      {
        cashMethod: "EFECTIVO",
      },
    )
    .andWhere("movement.createdAt >= :start", { start })
    .andWhere("movement.createdAt < :end", { end: endExclusive })
    .getMany();
  for (const movement of cashIncomes) {
    // Regla (1): solo efectivo (o sin método, el defecto de caja).
    addCollected(movement.createdAt, movement.amountCents, "EFECTIVO");
  }
  const nonCashCreditPayments = await AppDataSource.getRepository(
    CreditPaymentEntity,
  )
    .createQueryBuilder("payment")
    .where("payment.method IN (:...methods)", {
      methods: ["TRANSFERENCIA", "DEPOSITO"],
    })
    .andWhere("payment.paidAt >= :start", { start })
    .andWhere("payment.paidAt < :end", { end: endExclusive })
    .getMany();
  for (const payment of nonCashCreditPayments) {
    // Regla (2): abono a crédito de banco, en su propio método.
    addCollected(payment.paidAt, payment.amountCents, payment.method);
  }
  // Regla (3): anticipo de banco con cualquier paymentType, más el
  // legado TRANSFERENCIA/CRÉDITO sin depositMethod. El anticipo en
  // efectivo queda fuera (entra por la regla (1)).
  for (const order of inPeriod) {
    if (order.depositCents <= 0) continue;
    const depositMethod = order.depositMethod ?? null;
    const isBankDeposit =
      depositMethod === "TRANSFERENCIA" || depositMethod === "DEPOSITO";
    const isLegacyDepositWithoutMethod =
      depositMethod === null && order.paymentType !== "EFECTIVO";
    if (isBankDeposit || isLegacyDepositWithoutMethod) {
      // Regla (3): en el método del anticipo; el legado sin método
      // va a TRANSFERENCIA (ver la nota del reparto, arriba).
      addCollected(
        order.createdAt,
        order.depositCents,
        isBankDeposit ? depositMethod : "TRANSFERENCIA",
      );
    }
  }
  // Regla (4): saldo confirmado por transferencia al entregar
  // (confirmTransfer), como siempre.
  const transferDeliveries = await orders()
    .createQueryBuilder("order")
    .where("order.status = :status", { status: "ENTREGADO" })
    .andWhere("order.paymentType = :paymentType", {
      paymentType: "TRANSFERENCIA",
    })
    .andWhere("order.balanceCents = 0")
    .andWhere("order.deliveredAt >= :start", { start })
    .andWhere("order.deliveredAt < :end", { end: endExclusive })
    .getMany();
  // Abonos a la orden de esos pedidos entregados, para la regla (4):
  // el saldo confirmado a la entrega es lo que faltaba DESPUÉS de los
  // abonos, no total - anticipo a secas.
  const deliveredOrderPayments =
    transferDeliveries.length > 0
      ? await AppDataSource.getRepository(OrderPaymentEntity)
          .createQueryBuilder("payment")
          .where("payment.orderId IN (:...orderIds)", {
            orderIds: transferDeliveries.map((order) => order.id),
          })
          .getMany()
      : [];
  const paidByOrderId = new Map<string, number>();
  for (const payment of deliveredOrderPayments) {
    paidByOrderId.set(
      payment.orderId,
      (paidByOrderId.get(payment.orderId) ?? 0) + payment.amountCents,
    );
  }
  for (const order of transferDeliveries) {
    if (order.deliveredAt) {
      const confirmedCents =
        order.totalCents -
        order.depositCents -
        (paidByOrderId.get(order.id) ?? 0);
      // Regla (4): saldo confirmado a la entrega, por transferencia.
      addCollected(
        order.deliveredAt,
        Math.max(0, confirmedCents),
        "TRANSFERENCIA",
      );
    }
  }
  const nonCashOrderPayments = await AppDataSource.getRepository(
    OrderPaymentEntity,
  )
    .createQueryBuilder("payment")
    .where("payment.method IN (:...methods)", {
      methods: ["TRANSFERENCIA", "DEPOSITO"],
    })
    .andWhere("payment.createdAt >= :start", { start })
    .andWhere("payment.createdAt < :end", { end: endExclusive })
    .getMany();
  for (const payment of nonCashOrderPayments) {
    // Regla (5): abono a la orden de banco, en su propio método.
    addCollected(payment.createdAt, payment.amountCents, payment.method);
  }
  const refunds = await AppDataSource.getRepository(OrderRefundEntity)
    .createQueryBuilder("refund")
    .where("refund.createdAt >= :start", { start })
    .andWhere("refund.createdAt < :end", { end: endExclusive })
    .getMany();
  // Reembolsos del periodo en positivo, por método: el mismo monto
  // y el mismo método (null → EFECTIVO) con los que la regla (6)
  // resta del cobrado, para que bruto = neto + reembolsos cuadre
  // método a método.
  const refundsByMethodCents = emptyCollectedByMethod();
  for (const refund of refunds) {
    const method = refund.method ?? "EFECTIVO";
    // Regla (6): la devolución resta en su propio método (sin
    // método, en EFECTIVO, el defecto de caja) y, si restó dentro
    // del periodo, se acumula en positivo en su mismo método.
    if (addCollected(refund.createdAt, -refund.amountCents, method)) {
      refundsByMethodCents[method] += refund.amountCents;
    }
  }
  const collectedCents = revenueByDay.reduce(
    (acc, row) => acc + row.collectedCents,
    0,
  );
  // Reparto del periodo: la suma día a día del reparto diario, así
  // que cuadra con collectedCents por construcción.
  const collectedByMethodCents = emptyCollectedByMethod();
  for (const row of revenueByDay) {
    collectedByMethodCents.EFECTIVO += row.collectedByMethodCents.EFECTIVO;
    collectedByMethodCents.TRANSFERENCIA +=
      row.collectedByMethodCents.TRANSFERENCIA;
    collectedByMethodCents.DEPOSITO += row.collectedByMethodCents.DEPOSITO;
  }

  // Pedidos por estatus: foto actual de todos los pedidos, sin
  // filtro de periodo. De la misma foto salen pendingByStatus (solo
  // los estatus activos) y receivableCents (saldo de mostrador),
  // para que los tres números describan el mismo instante.
  const allOrdersNow = await orders().find({
    select: { status: true, paymentType: true, balanceCents: true },
  });
  const countByStatus = new Map<OrderStatus, number>();
  for (const order of allOrdersNow) {
    countByStatus.set(order.status, (countByStatus.get(order.status) ?? 0) + 1);
  }
  const ordersByStatus: DashboardStatusCount[] = ORDER_STATUSES.map(
    (status) => ({
      status,
      count: countByStatus.get(status) ?? 0,
    }),
  );
  const pendingByStatus: DashboardPendingByStatus = {
    PENDIENTE: countByStatus.get("PENDIENTE") ?? 0,
    EN_DISENO: countByStatus.get("EN_DISENO") ?? 0,
    CORTE_IMPRESION: countByStatus.get("CORTE_IMPRESION") ?? 0,
    ARMADO: countByStatus.get("ARMADO") ?? 0,
    LISTO_PARA_ENTREGA: countByStatus.get("LISTO_PARA_ENTREGA") ?? 0,
  };
  // Saldo por cobrar de mostrador: pedidos vivos (ni entregados ni
  // cancelados) sin crédito; el saldo a crédito ya vive en
  // pendingCreditCents y sumarlo aquí lo contaría dos veces.
  const receivableCents = allOrdersNow
    .filter(
      (order) =>
        order.status !== "ENTREGADO" &&
        order.status !== "CANCELADO" &&
        order.paymentType !== "CREDITO",
    )
    .reduce((acc, order) => acc + order.balanceCents, 0);

  // Clientes nuevos en el periodo.
  const newCustomersCount = await AppDataSource.getRepository(CustomerEntity)
    .createQueryBuilder("customer")
    .where("customer.createdAt >= :start", { start })
    .andWhere("customer.createdAt < :end", { end: endExclusive })
    .getCount();

  // Créditos: saldo pendiente total y cuántos están vencidos.
  const creditsRepo = AppDataSource.getRepository(CreditEntity);
  const openCredits = await creditsRepo.find({
    select: { pendingCents: true },
    where: { status: "PENDIENTE" },
  });
  const partialCredits = await creditsRepo.find({
    select: { pendingCents: true },
    where: { status: "PARCIAL" },
  });
  const pendingCreditCents = [...openCredits, ...partialCredits].reduce(
    (acc, c) => acc + c.pendingCents,
    0,
  );
  // Vencidos: saldo pendiente con dueDate pasada (estado derivado
  // VENCIDO). Antes se miraba nextDueDate, la próxima parcialidad;
  // ahora el crédito vence una sola vez. El backfill corre primero
  // para que un crédito legado sin dueDate también cuente.
  await ensureAllCreditDueDates();
  const overdueCredits = await creditsRepo
    .createQueryBuilder("credit")
    .select(["credit.id", "credit.totalCents", "credit.paidCents"])
    .where("credit.paidCents < credit.totalCents")
    .andWhere("credit.dueDate < :now", { now: new Date() })
    .getMany();
  const overdueCreditsCount = overdueCredits.length;
  const overdueCreditCents = overdueCredits.reduce(
    (acc, c) => acc + Math.max(0, c.totalCents - c.paidCents),
    0,
  );

  // Caja abierta: lo esperado (apertura + movimientos), calculado en
  // vivo; null si no hay.
  const cashExpectedCents = await getOpenSessionExpectedCents();

  return {
    period: {
      from: toLocalDateString(fromDate),
      to: toLocalDateString(toDate),
    },
    kpis: {
      ordersCount: valid.length,
      revenueCents,
      collectedCents,
      collectedByMethodCents,
      refundsByMethodCents,
      receivableCents,
      deliveredCount,
      pendingCount,
      cancelledCount,
      averageTicketCents:
        valid.length > 0 ? Math.round(revenueCents / valid.length) : 0,
      newCustomersCount,
      pendingCreditCents,
      overdueCreditsCount,
      overdueCreditCents,
      cashExpectedCents,
    },
    revenueByDay,
    ordersByStatus,
    pendingByStatus,
  };
}
