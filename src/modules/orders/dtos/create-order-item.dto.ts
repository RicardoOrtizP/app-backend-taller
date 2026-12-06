import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export class CreateOrderItemDto {
  /**Tipo base abierto, texto libre, llavero acrilico, taza... no es un enum cerrado */
  @IsString({ message: "El tipo de artículo debe ser texto." })
  @MinLength(1, { message: "Indica qué tipo de articulo es." })
  @MaxLength(150, {
    message: "El tipo de artículo no puede tener más de 150 caracteres.",
  })
  baseType!: string;

  @IsOptional()
  @IsString({ message: "El nombre del articulo debe ser texto." })
  @MaxLength(150, {
    message: "El nombre no puede tener más de 150 caracteres.",
  })
  name?: string;

  @IsString({ message: "La descripción debe ser texto." })
  @MinLength(1, { message: "Describe el artículo." })
  @MaxLength(500, {
    message: "La descripción no puede tener más de 500 caracteres.",
  })
  description!: string;

  @IsInt({ message: "La cantidad debe ser un número entero." })
  @Min(1, { message: "La cantidad mínima es 1." })
  @Max(10000, { message: "La cantidad máxima es 10000." })
  quantity!: number;

  @IsOptional()
  @IsString({ message: "Las medidas deben ser texto." })
  @MaxLength(80, {
    message: "Las medidas no pueden tener más de 80 caracteres.",
  })
  size?: string;

  @IsOptional()
  @IsString({ message: "El material debe ser texto." })
  @MaxLength(120, {
    message: "El material no puede tener más de 120 caracteres.",
  })
  material?: string;

  @IsOptional()
  @IsString({ message: "El color debe ser texto." })
  @MaxLength(80, { message: "El color no puede tener más de 80 caracteres." })
  color?: string;

  /** Producto del catálogo: si viene, se valida que exista y se reserva stock. */
  @IsOptional()
  @IsUUID("4", { message: "El producto debe ser un UUID válido." })
  productId?: string;

  @IsOptional()
  @IsInt({
    message: "El precio unitario debe ser un número entero de centavos.",
  })
  @Min(0, { message: "El precio unitario no puede ser negativo." })
  unitPriceCents?: number;
}
