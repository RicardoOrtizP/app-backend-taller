import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import {
  ALERT_OPERATORS,
  type AlertOperator,
} from "../entities/product.entity.js";
import { Type } from "class-transformer";
import {
  ProductOptionGroupInputDto,
  ProductVariantInputDto,
} from "./inventory.dto.ts.js";

export class UpdateProductDto {
  @IsOptional()
  @IsString({ message: "El nombre debe ser texto." })
  @MinLength(1, { message: "Escribe el nombre del producto." })
  @MaxLength(200, {
    message: "El nombre no puede tener más de 200 caracteres.",
  })
  name?: string;

  @IsOptional()
  @IsString({ message: "El SKU debe ser texto." })
  @MinLength(1, { message: "Escribe el SKU del producto." })
  @MaxLength(60, { message: "El SKU no puede tener más de 60 caracteres." })
  sku?: string;

  @IsOptional()
  @IsString({ message: "La categoría debe ser texto." })
  @MaxLength(80, {
    message: "La categoría no puede tener más de 80 caracteres.",
  })
  category?: string;

  @IsOptional()
  @IsString({ message: "La descripción debe ser texto." })
  @MaxLength(500, {
    message: "La descripción no puede tener más de 500 caracteres.",
  })
  description?: string;

  @IsOptional()
  @IsString({ message: "La unidad debe ser texto." })
  @MaxLength(30, { message: "La unidad no puede tener más de 30 caracteres." })
  unit?: string;

  @IsOptional()
  @IsInt({ message: "El precio debe ser un número entero de centavos." })
  @Min(0, { message: "El precio no puede ser negativo." })
  priceCents?: number;

  @IsOptional()
  @IsInt({ message: "El costo debe ser un número entero de centavos." })
  @Min(0, { message: "El costo no puede ser negativo." })
  costCents?: number;

  @IsOptional()
  @IsInt({ message: "El stock mínimo debe ser un número entero." })
  @Min(0, { message: "El stock mínimo no puede ser negativo." })
  stock?: number;

  @IsOptional()
  @IsInt({ message: "El stock mínimo debe ser un número entero." })
  @Min(0, { message: "El stock mínimo no puede ser negativo." })
  minStock?: number;

  @IsOptional()
  @IsInt({ message: "El umbral de alerta debe ser un número entero." })
  @Min(0, { message: "El umbral de alerta no puede ser negativo." })
  alertThreshold?: number;

  @IsOptional()
  @IsBoolean({ message: "alertEnabled debe ser verdadero o falso." })
  alertEnabled?: boolean;

  @IsOptional()
  @IsIn([...ALERT_OPERATORS], { message: "Operador de alerta no válido." })
  alertOperator?: AlertOperator;

  @IsOptional()
  @IsBoolean({ message: "isActive debe ser verdadero o falso." })
  isActive?: boolean;

  // Variantes del artículo (Color × Talla...), cada una con su
  // stock. Con variantes, el stock del producto es la suma de sus
  // stocks. Sin variantes, el stock se comporta como hoy.
  @IsOptional()
  @IsArray({ message: "Las variantes deben ser una lista." })
  @ValidateNested({ each: true })
  @Type(() => ProductVariantInputDto)
  @ArrayMaxSize(200, {
    message: "El producto no puede tener más de 200 variantes.",
  })
  variants?: ProductVariantInputDto[];

  // Grupos de opciones que cambian el precio (Técnica, Tamaño...).
  @IsOptional()
  @IsArray({ message: "Los grupos de opciones deben ser una lista." })
  @ValidateNested({ each: true })
  @Type(() => ProductOptionGroupInputDto)
  @ArrayMaxSize(50, {
    message: "El producto no puede tener más de 50 grupos de opciones.",
  })
  optionGroups?: ProductOptionGroupInputDto[];
}
