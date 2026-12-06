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
import { CustomerEntity } from "../customers/entities/customer.entity.js";
import { OrderEntity } from "../orders/entities/order.entity.js";
import {
  ORDER_STATUSES,
  type OrderStatus,
} from "../orders/types/order.types.js";
import type { DashboardQueryDto } from "./dashboard.dto.js";
// DashboardRevenueDay = ingresos de un día: fecha, pedidos creados ese
// día (sin cancelados) y lo que suman, más lo que se cobró ese día.
export interface DashboardRevenueDay {
  date: string; // YYYY-MM-DD
  ordersCount: number;
  revenueCents: number;
  /** Dinero cobrado ese día (efectivo + transferencias + depósitos). */
  collectedCents: number;
}

// DashboardStatusCount = cuántos pedidos hay HOY en cada estatus
// (foto actual del taller, sin filtro de periodo).
export interface DashboardStatusCount {
  status: OrderStatus;
  count: number;
}

// DashboardKpis = los números grandes del dashboard.
export interface DashboardKpis {
  /** Pedidos creados en el periodo, sin los cancelados. */
  ordersCount: number;
  /** Suma de los totales de esos pedidos (sin cancelados). */
  revenueCents: number;
  /**
   * Dinero cobrado en el periodo: lo que REALMENTE entró (efectivo en
   * caja + transferencias/depósitos + anticipos no-efectivo), no lo
   * vendido. Ver el cálculo en getDashboardStats.
   */
  collectedCents: number;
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
  /** Créditos con saldo pendiente y próxima fecha de cobro vencida. */
  overdueCreditsCount: number;
  /** Efectivo esperado en la caja abierta; null si no hay caja abierta. */
  cashExpectedCents: number | null;
}

export interface DashboardStats {
  period: { from: string; to: string };
  kpis: DashboardKpis;
  revenueByDay: DashboardRevenueDay[];
  ordersByStatus: DashboardStatusCount[];
}

// Estatus activos: todo lo que no es ENTREGADO ni CANCELADO.
const ACTIVE_STATUSES: OrderStatus[] = [
  "PENDIENTE",
  "EN_DISENO",
  "CORTE_IMPRESION",
  "ARMADO",
  "LISTO_PARA_ENTREGA",
];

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
  // Cuatro fuentes, cada una fechada el día en que llegó el dinero (hora
  // local); sin duplicar nada:
  //  1. INGRESOs de caja (efectivo: anticipos, abonos, saldos a entrega,
  //     ingresos manuales) — por fecha del movimiento.
  //  2. Abonos a crédito por transferencia o depósito (nunca pasan por
  //     caja) — por paidAt. Los abonos en efectivo ya están en (1) por
  //     el INGRESO enlazado al pago, así que aquí solo van los no-efectivo.
  //  3. Anticipos de pedidos TRANSFERENCIA o CRÉDITO creados en el
  //     periodo — por fecha de creación. Los de EFECTIVO ya están en (1)
  //     por el INGRESO del anticipo.
  //  4. Saldos de pedidos TRANSFERENCIA entregados en el periodo con el
  //     saldo confirmado en 0 — por fecha de entrega; el monto es el total
  //     menos el anticipo. Sin confirmar, el saldo sigue > 0 y no cuenta.
  //     (Los saldos en efectivo a entrega ya están en (1) por su INGRESO.)
  const addCollected = (day: Date, amountCents: number): void => {
    const row = byDay.get(toLocalDateString(day));
    if (row) row.collectedCents += amountCents;
  };
  const cashIncomes = await AppDataSource.getRepository(CashMovementEntity)
    .createQueryBuilder("movement")
    .where("movement.type = :type", { type: "INGRESO" })
    .andWhere("movement.createdAt >= :start", { start })
    .andWhere("movement.createdAt < :end", { end: endExclusive })
    .getMany();
  for (const movement of cashIncomes) {
    addCollected(movement.createdAt, movement.amountCents);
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
    addCollected(payment.paidAt, payment.amountCents);
  }
  for (const order of valid) {
    if (order.paymentType !== "EFECTIVO" && order.depositCents > 0) {
      addCollected(order.createdAt, order.depositCents);
    }
  }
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
  for (const order of transferDeliveries) {
    if (order.deliveredAt) {
      addCollected(order.deliveredAt, order.totalCents - order.depositCents);
    }
  }
  const collectedCents = revenueByDay.reduce(
    (acc, row) => acc + row.collectedCents,
    0,
  );

  // Pedidos por estatus: foto actual de todos los pedidos.
  const allStatuses = await orders().find({ select: { status: true } });
  const countByStatus = new Map<OrderStatus, number>();
  for (const order of allStatuses) {
    countByStatus.set(order.status, (countByStatus.get(order.status) ?? 0) + 1);
  }
  const ordersByStatus: DashboardStatusCount[] = ORDER_STATUSES.map(
    (status) => ({
      status,
      count: countByStatus.get(status) ?? 0,
    }),
  );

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
  const overdueCreditsCount = await creditsRepo
    .createQueryBuilder("credit")
    .where("credit.pendingCents > 0")
    .andWhere("credit.nextDueDate < :now", { now: new Date() })
    .getCount();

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
      deliveredCount,
      pendingCount,
      cancelledCount,
      averageTicketCents:
        valid.length > 0 ? Math.round(revenueCents / valid.length) : 0,
      newCustomersCount,
      pendingCreditCents,
      overdueCreditsCount,
      cashExpectedCents,
    },
    revenueByDay,
    ordersByStatus,
  };
}
