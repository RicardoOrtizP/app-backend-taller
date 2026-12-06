import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import {
  ALERT_OPERATORS,
  type AlertOperator,
} from "../entities/product.entity.js";

export class CreateProductDto {
  @IsString({ message: "El nombre debe ser texto." })
  @MinLength(1, { message: "Escribe el nombre del producto" })
  @MaxLength(200, {
    message: "El nombre no puede tener más de 200 caracteres.",
  })
  name!: string;

  @IsString({ message: "El SKU debe ser texto." })
  @MinLength(1, { message: "Escribe el SKU del producto." })
  @MaxLength(60, { message: "EL SKU no puede tener más de 60 caracteres." })
  sku!: string;

  @IsOptional()
  @IsString({ message: "La categoría debe ser texto." })
  @MaxLength(80, {
    message: "La categoría no puede tener más de 80 caracteres.",
  })
  category?: string;

  @IsOptional()
  @IsString({ message: "La unidad debe ser texto." })
  @MaxLength(30, { message: "La unidad no puede tener más de 30 caracteres." })
  unit?: string;

  @IsInt({ message: "El precio debe ser un número entero de centavos." })
  @Min(0, { message: "El precio no puede ser negativo." })
  priceCents!: number;

  @IsOptional()
  @IsInt({ message: "El costo debe ser un número entero de centavos." })
  @Min(0, { message: "El costo no puede ser negativo." })
  costCents?: number;

  @IsOptional()
  @IsInt({ message: "El stock debe ser un número entero." })
  @Min(0, { message: "El stock no puede ser negativo." })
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
  alertsEnabled?: boolean;

  @IsOptional()
  @IsIn([...ALERT_OPERATORS], { message: "Operador de alerta no válido." })
  alertOperator?: AlertOperator;
}
