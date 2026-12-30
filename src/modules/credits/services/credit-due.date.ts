/**
 * Fecha de vencimiento y estado derivado del crédito (funciones
 * puras, sin BD: se prueban solas en tests/unit).
 *
 * El crédito ya no se divide en parcialidades semanales: es UN solo
 * monto (total del pedido − anticipo) que vence en una sola fecha.
 * El cliente abona cuando quiera, lo que quiera, hasta saldar; no
 * hay intereses ni recargos.
 */

import type { CreditPublicStatus } from "../entities/credit.entity";

// computeCreditDueDate = calcularFechaVencimientoCredito: suma
// `weeks × 7` días a la fecha de creación y redondea HACIA ARRIBA
// al sábado siguiente en hora local del servidor; si el resultado
// ya cae en sábado, vence ese mismo sábado. El vencimiento es al
// FIN del día local (23:59:59.999), así el crédito se marca vencido
// recién desde el domingo. Ej.: creado vie 2026-12-18 a 4 semanas
// → +28 días = vie 2027-01-15 → vence sáb 2027-01-16 fin del día.
// Se trabaja con el calendario local (año/mes/día), no sumando
// milisegundos: así un cambio de horario de verano no corre la fecha.
export function computeCreditDueDate(createdAt: Date, weeks: number): Date {
  const created = new Date(createdAt);
  // 1º el día local de creación, sin la hora: el vencimiento no
  // depende de a qué hora se capturó el pedido.
  const due = new Date(
    created.getFullYear(),
    created.getMonth(),
    created.getDate(),
  );
  // 2º se suman las semanas completas (weeks × 7 días).
  due.setDate(due.getDate() + weeks * 7);
  // 3º redondeo hacia arriba al sábado (getDay 6 = sábado): si ya
  // es sábado se suman 0 días y vence ese mismo sábado.
  const daysUntilSaturday = (6 - due.getDay() + 7) % 7;
  due.setDate(due.getDate() + daysUntilSaturday);
  // 4º fin del día local: todo el sábado sigue al corriente.
  due.setHours(23, 59, 59, 999);
  return due;
}

/** Lo mínimo que necesita el estado derivado: montos y vencimiento. */
export interface CreditDerivedStatusInput {
  totalCents: number;
  paidCents: number;
  dueDate: Date | null;
}

export interface CreditDerivedStatus {
  /** Estado público: AL_CORRIENTE | VENCIDO | SALDADO. */
  status: CreditPublicStatus;
  /** Saldo restante: total − pagado, nunca negativo. */
  remainingCents: number;
  /** true solo si aún debe y el vencimiento ya pasó. */
  isOverdue: boolean;
  /** Días completos de retraso (0 si no está vencido). */
  daysOverdue: number;
}

// deriveCreditStatus = derivarEstadoCredito: calcula el estado
// público al leer, sin jobs ni transiciones guardadas. SALDADO gana
// siempre (aunque haya vencido antes de saldar); VENCIDO es deber
// con la fecha pasada; lo demás con saldo es AL_CORRIENTE.
// daysOverdue cuenta días COMPLETOS transcurridos desde el
// vencimiento: el domingo tras un sábado de vencimiento ya es
// VENCIDO pero con 0 días completos de retraso.
export function deriveCreditStatus(
  credit: CreditDerivedStatusInput,
  now: Date = new Date(),
): CreditDerivedStatus {
  const remainingCents = Math.max(0, credit.totalCents - credit.paidCents);
  if (remainingCents === 0) {
    return {
      status: "SALDADO",
      remainingCents,
      isOverdue: false,
      daysOverdue: 0,
    };
  }
  const dueTime = credit.dueDate ? new Date(credit.dueDate).getTime() : null;
  const isOverdue = dueTime !== null && dueTime < now.getTime();
  if (!isOverdue || dueTime === null) {
    return {
      status: "AL_CORRIENTE",
      remainingCents,
      isOverdue: false,
      daysOverdue: 0,
    };
  }
  const daysOverdue = Math.floor(
    (now.getTime() - dueTime) / (24 * 60 * 60 * 1000),
  );
  return { status: "VENCIDO", remainingCents, isOverdue: true, daysOverdue };
}
