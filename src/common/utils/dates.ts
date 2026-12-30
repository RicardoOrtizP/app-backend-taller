import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from "class-validator";
import { ValidationError } from "../../errors/http-errors.js";

export function isIsoDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
}

// La fecha de negocio se calcula en zona horaria configurable
export function businessToday(now = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: process.env.BUSINESS_TIME_ZONE ?? "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(now);
  const p = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${p("year")}-${p("month")}-${p("day")}`;
}

/** Conserva la fecha histórica al editar; rechaza seleccionar nuevas fechas pasadas. */
export function assertBusinessDate(
  value: string,
  label: string,
  previousValue?: string | null,
  today = businessToday(),
): void {
  if (!isIsoDate(value)) throw new ValidationError(`${label}: fecha inválida.`);
  if (value < today && value !== previousValue)
    throw new ValidationError(`${label} no puede ser anterior a hoy.`);
}

export function IsCalendarDate(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: "isCalendarDate",
      target: target.constructor,
      propertyName: propertyName.toString(),
      // Solo se incluye si viene: con exactOptionalPropertyTypes,
      // options: undefined no es asignable.
      ...(validationOptions ? { options: validationOptions } : {}),
      validator: {
        validate: (value: unknown) => isCalendarDateValue(value),
        defaultMessage: () => "La fecha debe tener formato YYYY-MM-DD.",
      },
    });
  };
}

export const isCalendarDateValue = (value: unknown): boolean => {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day)
  );
};
