// Canal por dónde llegó el pedido ( y por donde se le responde al cliente)
export type Channel = "TELEGRAM" | "WHATSAPP" | "PANEL";
export const CHANNELS: readonly Channel[] = [
  "TELEGRAM",
  "WHATSAPP",
  "PANEL",
] as const;

export type OrderStatus =
  | "PENDIENTE"
  | "EN_DISENO"
  | "CORTE_IMPRESION"
  | "ARMADO"
  | "LISTO_PARA_ENTREGA"
  | "ENTREGADO"
  | "CANCELADO";

export const ORDER_STATUSES: readonly OrderStatus[] = [
  "PENDIENTE",
  "EN_DISENO",
  "CORTE_IMPRESION",
  "ARMADO",
  "LISTO_PARA_ENTREGA",
  "ENTREGADO",
  "CANCELADO",
] as const;

// Estados que en el Kanban muestra (los no terminales)
export const KANBAN_STATUSES: readonly OrderStatus[] = [
  "PENDIENTE",
  "EN_DISENO",
  "CORTE_IMPRESION",
  "ARMADO",
  "LISTO_PARA_ENTREGA",
] as const;

export const TERMINAL_STATUSES: readonly OrderStatus[] = [
  "ENTREGADO",
  "CANCELADO",
] as const;

export const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> =
  {
    PENDIENTE: [
      "EN_DISENO",
      "CORTE_IMPRESION",
      "ARMADO",
      "LISTO_PARA_ENTREGA",
      "ENTREGADO",
      "CANCELADO",
    ],
    EN_DISENO: [
      "PENDIENTE",
      "CORTE_IMPRESION",
      "ARMADO",
      "LISTO_PARA_ENTREGA",
      "ENTREGADO",
      "CANCELADO",
    ],
    CORTE_IMPRESION: [
      "EN_DISENO",
      "PENDIENTE",
      "ARMADO",
      "LISTO_PARA_ENTREGA",
      "ENTREGADO",
      "CANCELADO",
    ],
    ARMADO: [
      "EN_DISENO",
      "CORTE_IMPRESION",
      "PENDIENTE",
      "LISTO_PARA_ENTREGA",
      "ENTREGADO",
      "CANCELADO",
    ],
    LISTO_PARA_ENTREGA: [
      "EN_DISENO",
      "CORTE_IMPRESION",
      "ARMADO",
      "PENDIENTE",
      "ENTREGADO",
      "CANCELADO",
    ],
    ENTREGADO: [],
    CANCELADO: [],
  };

// ¿Se puede pasar de 'from' a 'to' según la máquina de estados?
export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

// Medio por el que el cliente proporciono la imagen de referencia
export type ReferenceSource =
  | "SIN_REFERENCIA"
  | "WHATSAPP"
  | "TELEGRAM"
  | "MESSENGER"
  | "EMAIL";

export const REFERENCE_SOURCES: readonly ReferenceSource[] = [
  "SIN_REFERENCIA",
  "WHATSAPP",
  "TELEGRAM",
  "MESSENGER",
  "EMAIL",
] as const;

// Tipo de pago del pedido Credito crea un Credit automaticamente
export type PaymentType = "EFECTIVO" | "TRANSFERENCIA" | "CREDITO";

export const PAYMENT_TYPES: readonly PaymentType[] = [
  "EFECTIVO",
  "TRANSFERENCIA",
  "CREDITO",
] as const;

// Tipo de descuento aplicado sobre el subtotal
export type DiscountType = "SIN_DESCUENTO" | "PORCENTAJE" | "MONTO_FIJO";

export const DISCOUNT_TYPES: readonly DiscountType[] = [
  "SIN_DESCUENTO",
  "PORCENTAJE",
  "MONTO_FIJO",
] as const;

export type DepositMethod = "EFECTIVO" | "TRANSFERENCIA" | "DEPOSITO";
export const DEPOSIT_METHODS: readonly DepositMethod[] = [
  "EFECTIVO",
  "TRANSFERENCIA",
  "DEPOSITO",
] as const;

/**
 * Método con el que se cobró el SALDO a la entrega
 * (`balancePaymentMethod` de `PATCH /:id/status`). Son los mismos
 * tres métodos del anticipo y también es libre en pedidos de
 * contado; en crédito no se usa (el saldo queda en el crédito).
 */
export type BalancePaymentMethod = DepositMethod;
export const BALANCE_PAYMENT_METHODS: readonly BalancePaymentMethod[] =
  DEPOSIT_METHODS;

export interface OrderItemConfigurationVariant {
  id: string;
  attributes: Record<string, string>;
}
export interface OrderItemConfigurationGroup {
  groupId: string;
  groupName: string;
  optionId: string;
  label: string;
  priceDeltaCents: number;
  text?: string;
}
export interface OrderItemConfigurationExtra {
  detail: string;
  priceDeltaCents: number;
}
export interface OrderItemConfiguration {
  variant: OrderItemConfigurationVariant | null;
  groups: OrderItemConfigurationGroup[];
  extras: OrderItemConfigurationExtra[];
}

/**
 * Normaliza un telefomo a solo digitos ('+52 41 4214 5588' -> '4142145588')
 * esl la clave de deduplicacion de clientes dos telefonos que dolo difieren en espacios, guiones o +
 * El prefijo de pais de mexico 52 o 521 se quita
 */
export function normalizePhone(
  phone: string | null | undefined,
): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 13 && digits.startsWith("521"))
    digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith("52"))
    digits = digits.slice(2);
  return digits.length > 0 ? digits : null;
}

/** Teléfono listo para `wa.me`: en México, 10 dígitos -> prefijo 52. */
export function phoneForWhatsApp(
  phone: string | null | undefined,
): string | null {
  const digits = normalizePhone(phone);
  if (!digits) return null;
  if (digits.length === 10) return `52${digits}`;
  return digits;
}

// Semanas permitidas para el plan a crédito: 2, 4, 6 u 8 (default 4).
export const CREDIT_WEEKS_OPTIONS: readonly number[] = [2, 4, 6, 8] as const;

/** Patrón básico del RFC mexicano: 3-4 letras, 6 dígitos de fecha, 3 alfanuméricos. */
export const RFC_PATTERN = /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/;

/** IVA en México: 16% sobre la base (subtotal - descuento), solo con factura. */
export const IVA_RATE = 0.16;

/**
 * Campos fiscales de un pedido, en el orden en que se capturan y en
 * que salen en `billingMissingFields`. Son los datos que pide el
 * CFDI: razón social, RFC, régimen fiscal, uso de CFDI, código
 * postal del domicilio fiscal y correo al que se manda la factura.
 * Todos son OPCIONALES al crear y al editar (puede que el cliente
 * aún no los tenga): si `needsInvoice` es true y falta alguno, el
 * pedido se guarda igual y `billingMissingFields` avisa cuáles
 * faltan; solo el FORMATO se valida cuando el dato sí viene.
 */
export type BillingField =
  | "billingRazonSocial"
  | "billingRfc"
  | "billingRegimenFiscal"
  | "billingUsoCfdi";

/** BILLING_FIELDS = campos fiscales: la lista canónica, en orden de captura. */
export const BILLING_FIELDS: readonly BillingField[] = [
  "billingRazonSocial",
  "billingRfc",
  "billingRegimenFiscal",
  "billingUsoCfdi",
] as const;
