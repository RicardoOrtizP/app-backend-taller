import { ValidationError } from "../../errors/http-errors.js";

/** Conversión segura para montos con signo (movimientos de cargo y abono). */
export const signedCentsTransformer = {
  to(value: number): string {
    assertSafeCents(value);
    return String(value);
  },
  from(value: string | number): number {
    const parsed = Number(value);
    assertSafeCents(parsed);
    return parsed;
  },
};

export function assertSafeCents(value: number): void {
  if (!Number.isSafeInteger(value))
    throw new ValidationError("Importe fuera del rango admitido.");
}

/** Efectivo neto que realmente ingresó al negocio. */
export function calculateCashChange(
  amountCents: number,
  tenderedCents: number,
) {
  assertSafeCents(amountCents);
  assertSafeCents(tenderedCents);
  if (amountCents <= 0 || tenderedCents < amountCents) {
    throw new ValidationError(
      "El efectivo recibido es menor que el importe del pago.",
    );
  }
  return tenderedCents - amountCents;
}

/** Sólo movimientos CASH afectan el fondo físico de la caja. */
export function expectedCashCents(
  openingCents: number,
  movements: Array<{ method: string; amountCents: number }>,
) {
  const result = movements.reduce(
    (total, movement) =>
      total + (movement.method === "CASH" ? movement.amountCents : 0),
    openingCents,
  );
  assertSafeCents(result);
  return result;
}

/** Nullable bigint debe conservar NULL, sin convertirlo accidentalmente en 0. */
export const nullableCentsTransformer = {
  to(value: number | null): string | null {
    if (value === null || value === undefined) return null;
    assertSafeCents(value);
    if (value < 0)
      throw new ValidationError("El importe no puede ser negativo.");
    return String(value);
  },
  from(value: string | number | null): number | null {
    if (value === null || value === undefined) return null;
    const parsed = Number(value);
    assertSafeCents(parsed);
    if (parsed < 0) throw new Error("Importe negativo inesperado.");
    return parsed;
  },
};

export const nullableSignedCentsTransformer = {
  to(value: number | null): string | null {
    return value === null || value === undefined
      ? null
      : signedCentsTransformer.to(value);
  },
  from(value: string | number | null): number | null {
    return value === null || value === undefined
      ? null
      : signedCentsTransformer.from(value);
  },
};
