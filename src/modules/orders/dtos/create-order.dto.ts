import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { RegisterCustomerDto } from "../../customers/dtos/register-customer.dto.js";
import { CreateOrderItemDto } from "./create-order-item.dto.js";
import {
  CREDIT_WEEKS_OPTIONS,
  DEPOSIT_METHODS,
  DISCOUNT_TYPES,
  PAYMENT_TYPES,
  REFERENCE_SOURCES,
  RFC_PATTERN,
  type DepositMethod,
  type DiscountType,
  type PaymentType,
  type ReferenceSource,
} from "../types/order.types.js";

export class CreateOrderDto {
  /** Si viene, se usa ese cliente y `customer` es opcional. */
  @IsOptional()
  @IsUUID("4", { message: "El cliente debe ser un UUID válido." })
  customerId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => RegisterCustomerDto)
  customer?: RegisterCustomerDto;

  /** Un pedido lleva de 1 a 20 artículos. Vacío = 422. */
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  @ArrayMinSize(1, { message: "El pedido debe tener al menos un artículo." })
  @ArrayMaxSize(20, {
    message: "El pedido no puede tener más de 20 artículos.",
  })
  items!: CreateOrderItemDto[];

  /** Fecha de entrega prevista (YYYY-MM-DD). */
  @IsOptional()
  @IsDateString(
    {},
    { message: "La fecha de entrega debe ser una fecha válida (YYYY-MM-DD)." },
  )
  expectedDeliveryDate?: string;

  @IsOptional()
  @IsIn([...REFERENCE_SOURCES], { message: "Medio de referencia no válido." })
  referenceSource?: ReferenceSource;

  @IsOptional()
  @IsIn([...PAYMENT_TYPES], { message: "Tipo de pago no válido." })
  paymentType?: PaymentType;

  @IsOptional()
  @IsIn([...DISCOUNT_TYPES], { message: "Tipo de descuento no válido." })
  discountType?: DiscountType;

  /** 0-100, solo con PORCENTAJE. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "El porcentaje de descuento debe ser un número entero." })
  @Min(0, { message: "El porcentaje mínimo es 0." })
  @Max(100, { message: "El porcentaje máximo es 100." })
  discountPercent?: number;

  /** Monto fijo en centavos, solo con MONTO_FIJO. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({
    message: "El monto de descuento debe ser un número entero de centavos.",
  })
  @Min(0, { message: "El monto de descuento no puede ser negativo." })
  discountCents?: number;

  /**
   * Método con el que se pagó el anticipo: LIBRE con cualquier tipo
   * de pago (contado o crédito). Si no viene, el servicio resuelve
   * por defecto EFECTIVO→EFECTIVO y TRANSFERENCIA→TRANSFERENCIA; en
   * CRÉDITO sin método el anticipo no se registra solo
   * (retrocompatible). Sin anticipo se ignora. La cuenta destino sí
   * se valida contra el método resuelto (ver `depositBankAccountId`).
   */
  @IsOptional()
  @IsIn([...DEPOSIT_METHODS], { message: "Método de anticipo no válido." })
  depositMethod?: DepositMethod;

  /**
   * Cuenta bancaria destino del anticipo. La coherencia con el
   * método resuelto se valida en el servicio (422 con
   * `depositBankAccountId`, igual que la cuenta de un abono):
   * anticipo por TRANSFERENCIA/DEPOSITO exige una cuenta activa
   * existente; en EFECTIVO no lleva cuenta; y en CRÉDITO sin
   * `depositMethod` tampoco (sin método de banco no hay cuenta).
   * Sin anticipo se ignora, igual que `depositMethod`.
   */
  @IsOptional()
  @IsUUID("4", {
    message: "La cuenta destino del anticipo debe ser un UUID válido.",
  })
  depositBankAccountId?: string;

  /** Anticipo inicial en centavos; no puede superar el total (se valida en el servicio). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "El anticipo debe ser un número entero de centavos." })
  @Min(0, { message: "El anticipo no puede ser negativo." })
  depositCents?: number;

  /** Semanas del plan a crédito: 2, 4, 6 u 8 (default 4). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "Las semanas deben ser un número entero." })
  @IsIn([...CREDIT_WEEKS_OPTIONS], {
    message: "Las semanas del crédito deben ser 1, 2, 4, 6 u 8.",
  })
  creditWeeks?: number;

  @IsOptional()
  @IsBoolean({ message: "needsInvoice debe ser verdadero o falso." })
  needsInvoice?: boolean;

  @IsOptional()
  @IsString({ message: "La razón social debe ser texto." })
  @MaxLength(200, {
    message: "La razón social no puede tener más de 200 caracteres.",
  })
  billingRazonSocial?: string;
  /*
  @IsOptional()
  @IsString({ message: "El RFC debe ser texto." })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toUpperCase() : value,
  )
  @Matches(RFC_PATTERN, { message: "El RFC no tiene un formato válido." })
  billingRfc?: string;*/
  @IsOptional()
  @IsString({ message: "El RFC debe ser texto." })
  @Transform(({ value }) => {
    if (typeof value !== "string") return value;
    const trimmed = value.trim().toUpperCase();
    // Vacío = sin dato: null, para que @IsOptional salte el formato
    // y en edición signifique borrar el RFC guardado.
    return trimmed === "" ? null : trimmed;
  })
  @Matches(RFC_PATTERN, { message: "El RFC no tiene un formato válido." })
  billingRfc?: string | null;

  @IsOptional()
  @IsString({ message: "El régimen fiscal debe ser texto." })
  @MaxLength(120, {
    message: "El régimen fiscal no puede tener más de 120 caracteres.",
  })
  billingRegimenFiscal?: string;

  @IsOptional()
  @IsString({ message: "El uso de CFDI debe ser texto." })
  @MaxLength(120, {
    message: "El uso de CFDI no puede tener más de 120 caracteres.",
  })
  billingUsoCfdi?: string;
}
