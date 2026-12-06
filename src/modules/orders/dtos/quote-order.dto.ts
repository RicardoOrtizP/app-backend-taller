import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, ValidateNested } from "class-validator";
import { QuoteOrderItemDto } from "./quote-order-item.dto.js";

/** Cotizar: ponerle precio a uno o varios artículos del pedido (solo en PENDIENTE). */
export class QuoteOrderDto {
  @ValidateNested({ each: true })
  @Type(() => QuoteOrderItemDto)
  @ArrayMinSize(1, { message: "Indica al menos un artículo para cotizar." })
  @ArrayMaxSize(20, {
    message: "No se pueden cotizar más de 20 artículos a la vez.",
  })
  items!: QuoteOrderItemDto[];
}
