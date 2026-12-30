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
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { CreateOrderItemDto } from "./create-order-item.dto.js";
import {
  DISCOUNT_TYPES,
  RFC_PATTERN,
  type DiscountType,
} from "../types/order.types.js";

/**
 * Editar un pedido (`PATCH /api/orders/:id`): reemplazo COMPLETO de
 * los artículos (1-20) + descuento, notas y fecha de entrega.
 * NO incluye cliente, `paymentType` ni `depositCents`: el cliente no
 * se cambia, el tipo de pago tampoco y el anticipo es dinero ya
 * pagado. Si vienen en el cuerpo, `validateDto` los rechaza con 422
 * (whitelist). Si no se manda `discountType`, se conserva el del
 * pedido; si se manda, se aplican sus reglas (PORCENTAJE necesita
 * `discountPercent`, MONTO_FIJO necesita `discountCents`).
 */
// trimToNull = recortar o vaciar: recorta espacios y pasa "" a null, para que un campo fiscal vacío cuente como "aún no se tiene" y no como formato inválido.
function trimToNull(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

// trimUpperToNull = recortar, pasar a mayúsculas o vaciar: igual que trimToNull, pero el RFC siempre se guarda en mayúsculas.
function trimUpperToNull(value: unknown): unknown {
  const trimmed = trimToNull(value);
  return typeof trimmed === "string" ? trimmed.toUpperCase() : trimmed;
}
export class UpdateOrderDto {
  /** Reemplazo completo de los artículos: los viejos se borran y se insertan estos. */
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  @ArrayMinSize(1, { message: "El pedido debe tener al menos un artículo." })
  @ArrayMaxSize(20, {
    message: "El pedido no puede tener más de 20 artículos.",
  })
  items!: CreateOrderItemDto[];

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

  @IsOptional()
  @IsString({ message: "Las notas deben ser texto." })
  @MaxLength(500, {
    message: "Las notas no pueden tener más de 500 caracteres.",
  })
  notes?: string;

  /** Fecha de entrega prevista (YYYY-MM-DD). */
  @IsOptional()
  @IsDateString(
    {},
    { message: "La fecha de entrega debe ser una fecha válida (YYYY-MM-DD)." },
  )
  expectedDeliveryDate?: string;

  /**
   * Activar o desactivar la factura en edición: true suma IVA 16%
   * al total, false lo quita (los datos fiscales guardados se
   * conservan por si se reactiva). Si no viene, se conserva.
   */
  @IsOptional()
  @IsBoolean({ message: "needsInvoice debe ser verdadero o falso." })
  needsInvoice?: boolean;

  @IsOptional()
  @Transform(({ value }) => trimToNull(value))
  @IsString({ message: "La razón social debe ser texto." })
  @MaxLength(200, {
    message: "La razón social no puede tener más de 200 caracteres.",
  })
  billingRazonSocial?: string | null;

  @IsOptional()
  @Transform(({ value }) => trimUpperToNull(value))
  @IsString({ message: "El RFC debe ser texto." })
  @Matches(RFC_PATTERN, { message: "El RFC no tiene un formato válido." })
  billingRfc?: string | null;

  @IsOptional()
  @Transform(({ value }) => trimToNull(value))
  @IsString({ message: "El régimen fiscal debe ser texto." })
  @MaxLength(120, {
    message: "El régimen fiscal no puede tener más de 120 caracteres.",
  })
  billingRegimenFiscal?: string | null;

  @IsOptional()
  @Transform(({ value }) => trimToNull(value))
  @IsString({ message: "El uso de CFDI debe ser texto." })
  @MaxLength(120, {
    message: "El uso de CFDI no puede tener más de 120 caracteres.",
  })
  billingUsoCfdi?: string | null;
}
