import { ValidationError } from "../../errors/http-errors.js";
import { businessToday, isIsoDate } from "./dates.js";

// Suma días a YYYY-MM-DD sin depender de la zona horaria del servidor
export function shiftDate(date: string, days: number): string {
  if (!isIsoDate(date)) throw new ValidationError("Fecha inválida.");
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

// Semana del corte: domingo - sabado por defecto, endExclusive facilita filtros SQL.
export function creditWeek(
  date: string = businessToday(),
  cutWeekday = Number(process.env.CREDIT_CUT_WEEKDAY) ?? 6,
) {
  if (
    !isIsoDate(date) ||
    !Number.isInteger(cutWeekday) ||
    cutWeekday < 0 ||
    cutWeekday > 6
  ) {
    throw new ValidationError("Fecha o día de corte inválido.");
  }
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const end = shiftDate(date, (cutWeekday - weekday + 7) % 7);
  return { start: shiftDate(end, -6), end, endExclusive: shiftDate(end, 1) };
}

/** Límite SQL: fecha local convertida por PostgreSQL a instante UTC. */
export const BUSINESS_TZ =
  process.env.BUSINESS_TIME_ZONE ?? "America/Mexico_City";
