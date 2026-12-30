import { Type } from "class-transformer";
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";

export class CreateOrderItemConfigurationDto {
  @IsUUID("4", { message: "El grupo de opciones debe ser un UUID válido." })
  groupId!: string;

  @IsUUID("4", { message: "La opción debe ser un UUID válido" })
  optionId!: string;

  /**Texto escrito por el cliente (solo grupos TEXT) */
  @IsOptional()
  @IsString({ message: "El texto debe ser texto." })
  @MaxLength(500, { message: "El texto no puede tener más de 500 caracteres." })
  text?: string;
}

export class CreateOrderItemExtraDto {
  @IsString({ message: "El detalle del extra debe ser texto." })
  @MinLength(1, { message: "Describe el extra." })
  @MaxLength(200, {
    message: "El detalle del extra no puede tener más de 200 caracteres.",
  })
  detail!: string;

  @IsInt({
    message: "El aumento del extra debe ser un número entero de centavos.",
  })
  @Min(0, { message: "El aumento del extra no puede ser negativo." })
  priceDeltaCents!: number;
}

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
  // Variante elegida del producto (Color x Talla...) Solo un productId
  @IsOptional()
  @IsUUID("4", { message: "La variante debe ser un UUID válido." })
  variantId!: string;
  /**
   * Opciones elegidas de los grupos del catalogo. Solo con productId.
   * El precio se calcula en el servidor (base + aumentos): lo que mande el frontend en unitPirceCents se ignora para estos articulos
   */

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemConfigurationDto)
  configuration!: CreateOrderItemConfigurationDto[];

  /** Extras libres con aumento de precio. Solo con productId. */
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemExtraDto)
  extras?: CreateOrderItemExtraDto[];

  /** Atributos abiertos extra, ej. `{ "talla": "M", "grosorMm": 3 }`. */
  @IsOptional()
  @IsObject({ message: "Las especificaciones deben ser un objeto." })
  specs?: Record<string, string | number>;

  @IsOptional()
  @IsInt({
    message: "El precio unitario debe ser un número entero de centavos.",
  })
  @Min(0, { message: "El precio unitario no puede ser negativo." })
  unitPriceCents?: number;
}
