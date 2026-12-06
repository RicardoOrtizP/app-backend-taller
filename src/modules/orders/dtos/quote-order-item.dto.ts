import { IsInt, IsUUID, Min } from "class-validator";

export class QuoteOrderItemDto {
  @IsUUID("4", { message: "El id del artículo debe ser un UUID válido." })
  orderItemId!: string;

  @IsInt({
    message: "El precio unitario debe ser un número entero de centavos.",
  })
  @Min(0, { message: "El precio unitario no puede ser negativo." })
  unitPriceCents!: number;
}
