import { randomInt } from "node:crypto";
import { IVA_RATE, type DiscountType } from "../types/order.types.js";

/**
 * Folio legible para el cliente 'PED-20261115-AB12'
 * La fecha es la del día en que se crea el pedido (UTC, como todas las fechas que guardamos)
 * y el sufijo son 4 caracteres aleatorios
 * A-Z0-9, con eso el folio es único en la practica y si chocara
 * la columna unique en la BD y el servicio reintenta.
 */
const FOLIO_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
// generateFolio = generar folio: crea el folio legible PED-AAAAMMDD-XXXX del pedido.
export function generateFolio(now: Date = new Date()): string {
  const yyymmdd = now.toISOString().slice(0, 10).replaceAll("-", "");
  let suffix = "";

  for (let i = 0; i < 4; i += 1) {
    suffix += FOLIO_ALPHABET[randomInt(FOLIO_ALPHABET.length)];
  }

  return `PED-${yyymmdd}-${suffix}`;
}

/**
 * Subtotal de un articulo: cantidad x precio unitario
 *
 * El precio es opcional por diseño: un articulo abierto (el cliente, describe lo que quiere y el taller aun no lo cotiza)
 * no tiene precio todavia, y su subtotal es null, no 0 - 0 significaria 'gratis' y confundiria el total. Un precio de 0 es valido
 * (articulo de cortesia) y da subtotal 0
 */
// computeSubtotal = calcular subtotal del articulo: cantidad por precio unitario; sin precio devuelve null, no 0
export function computeItemSubtotal(
  quantity: number,
  unitPriceCents: number | null | undefined,
): number | null {
  if (unitPriceCents === null || unitPriceCents === undefined) return null;
  return quantity * unitPriceCents;
}

// Lo mínim que necesita el total: cantidad, precio o subtotal ya calculado
export interface PricedItem {
  quantity: number;
  unitPriceCents?: number | null;
  subtotalCents?: number | null;
}
/**
 * Total del pedido: suma de los subtotales que SI tienen precio
 * Los articulos sin cotizar no aportan nada (ni 0 engañosos: el total es
 * 0 cuando ninguno está cotizado, y sube al cotizar cada uno).
 * Dinero siempre en centavos enteros, nunca float: asi no hay errores de redondeo de $10.99 +$0.01
 */
// computeOrderTotal = calcular total del pedido: suma solo los subtotales de los articulos que ya tienen precio.
export function computeOrderTotal(items: PricedItem[]): number {
  return items.reduce((total, item) => {
    const subtotal =
      item.subtotalCents ??
      computeItemSubtotal(item.quantity, item.unitPriceCents);
    return total + (subtotal ?? 0);
  }, 0);
}

export interface DiscountInput {
  discountType: DiscountType;
  /**0 - 100 solo con PORCENTAJE */
  discountPercent?: number | null | undefined;
  // Monto fijo en centavos, solo con MONTO_FIJO
  discountCents?: number | null | undefined;
}

/**
 * Descuento en centavos sobre el subtotal, capado al subtotal
 * un descuento nunca deja la base en negativo, PORCENTAJE se redondea al centa más cercano ('Math.round')
 */
// computeDiscountCents = calcular descuento en centavos: porcentaje sobre el subtotal, o monto fijo, nunca mayor que el subtotal.
export function computeDiscountCents(
  subtotalCents: number,
  input: DiscountInput,
): number {
  if (input.discountType === "PORCENTAJE") {
    const percent = input.discountPercent ?? 0;
    return Math.min(subtotalCents, Math.round((subtotalCents * percent) / 100));
  }
  if (input.discountType === "MONTO_FIJO") {
    return Math.min(subtotalCents, Math.max(0, input.discountCents ?? 0));
  }
  // Si no hay descuento retorna 0
  return 0;
}

export interface OrdertotalsInput extends DiscountInput {
  subtotalCents: number;
  // true - el cliente pidio factura: se agrega el IVA del 16% sobre la base
  needsInvoice: boolean;
  // Anticipo ya pagado, en centavos
  depositCents?: number;
  // Pagos posteriores (abonos a crédito), en centavos.
  paidCents?: number;
}
export interface OrderTotals {
  subtotalCents: number;
  discountCents: number;
  // base = subtotal - descuento, sobre la que se calcula el IVA
  baseCents: number;
  ivaCents: number;
  totalCents: number;
  // lo que falta por cobrar: total - anticipo - pagos. Nunca negativo
  balanceCents: number;
}
/**
 * Cálculo completo del pedido, en funciones puras (testeable sin DB)
 * subtotal = suma de articulos con precio
 * descuento = % sobre subtotal o monto fijo (capado a subtotal)
 * base = subtotal - descuento
 * iva = round(base * 0.16) solo si needsInvoice, si no 0
 * total = base + iva
 * saldo = total - anticipo - pagos (minimo 0)
 */
// computeOrderTotals = calcular totales del pedido: subtotal menos descuento, más IVA si hay factura, menos anticipo y pagos.
export function computeOrderTotals(input: OrdertotalsInput): OrderTotals {
  const subtotalCents = Math.max(0, input.subtotalCents);
  const discountCents = computeDiscountCents(subtotalCents, input);
  const baseCents = subtotalCents - discountCents;
  const ivaCents = input.needsInvoice ? Math.round(baseCents * IVA_RATE) : 0;
  const totalCents = baseCents + ivaCents;
  const balanceCents = Math.max(
    0,
    totalCents - (input.depositCents ?? 0) - (input.paidCents ?? 0),
  );
  return {
    subtotalCents,
    discountCents,
    baseCents,
    ivaCents,
    totalCents,
    balanceCents,
  };
}

/**
 * Reparto de un monto en N parcialidades: floor en las primeras, el resto en las ultima
 */
// splitIntoInstallments = repartir en parcialidades: divide el monto en N semanas; el resto queda en la última.
export function splitIntoInstallments(
  totalCents: number,
  weeks: number,
): number[] {
  if (weeks <= 0) return [];
  const base = Math.floor(totalCents / weeks);
  const amounts = Array.from({ length: weeks }, () => base);
  amounts[weeks - 1]! += totalCents - base * weeks;
  return amounts;
}

/**
 * Folio legible para el cliente: `FOL` + año + número consecutivo
 * de 6 dígitos con ceros a la izquierda (`FOL2026000001`).
 *
 * El número es consecutivo POR AÑO y reinicia cada año: cada año
 * tiene su propio contador (ver `FolioCounter` y `nextFolio` en
 * `orders.service.ts`). Esta función solo formatea: no toca la
 * base de datos y no decide qué número toca, eso lo hace `nextFolio`.
 */
// formatFolio = formatear folio: FOL + año + número de 6 dígitos con ceros.
// Ej: formatFolio(2026, 1) = "FOL2026000001". padStart no recorta:
// si el número pasara de 999999, el folio simplemente crece a 7 dígitos.
export function formatFolio(year: number, consecutive: number): string {
  return `FOL${year}${String(consecutive).padStart(6, "0")}`;
}
