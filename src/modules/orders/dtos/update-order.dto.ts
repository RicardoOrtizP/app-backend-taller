import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { CreateOrderItemDto } from "./create-order-item.dto.js";
import { DISCOUNT_TYPES, type DiscountType } from "../types/order.types.js";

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
}
