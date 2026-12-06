// DashboardRevenueDay = ingresos de un día: fecha, pedidos creados ese

import { AppDataSource } from "../../config/data-source.js";
import { BadRequestError } from "../../errors/http-errors.js";
import {
  getOpenSession,
  getOpenSessionExpectedCents,
} from "../cash/services/cash.service.js";
import { CreditEntity } from "../credits/entities/credit.entity.js";
import { CustomerEntity } from "../customers/entities/customer.entity.js";
import { OrderEntity } from "../orders/entities/order.entity.js";
import {
  ORDER_STATUSES,
  type OrderStatus,
} from "../orders/types/order.types.js";
import type { DashboardQueryDto } from "./dashboard.dto.js";

// día (sin cancelados) y lo que suman.
export interface DashboardRevenueDay {
  date: string; // YYYY-MM-DD
  ordersCount: number;
  revenueCents: number;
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
    });
  }
  const byDay = new Map(revenueByDay.map((row) => [row.date, row]));
  for (const order of valid) {
    const row = byDay.get(toLocalDateString(order.createdAt));
    if (!row) continue;
    row.ordersCount += 1;
    row.revenueCents += order.totalCents;
  }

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

  // Caja abierta: lo esperado (apertura + movimientos); null si no hay.
  const openSession = await getOpenSession();
  //   const cashExpectedCents = openSession ? openSession.expectedCents : null;
  const cashExpectedCents = await getOpenSessionExpectedCents();

  return {
    period: {
      from: toLocalDateString(fromDate),
      to: toLocalDateString(toDate),
    },
    kpis: {
      ordersCount: valid.length,
      revenueCents,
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
