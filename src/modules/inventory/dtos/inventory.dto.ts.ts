import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import {
  PRODUCT_OPTION_GROUP_TYPES,
  type ProductOptionGroupType,
} from "../entities/product-option-group.entity.js";
import { Type } from "class-transformer";

// ProductVariantInputDto = variante que llega en el formulario: combinación de atributos con su stock.
// El "no vacío" de los atributos lo valida el servicio (validateCatalogTree): @IsNotEmptyObject no acepta mensaje en esta versión.
export class ProductVariantInputDto {
  @IsObject({ message: "Los atributos de la variante deben ser un objeto." })
  attributes!: Record<string, string>;

  @IsInt({ message: "El stock de la variante debe ser un número entero." })
  @Min(0, { message: "El stock de la variante no puede ser negativo." })
  stock!: number;
}

export class ProductOptionInputDto {
  @IsString({ message: "La etiqueta de la opción debe ser texto." })
  @MinLength(1, { message: "Escribe la etiqueta de la opción." })
  @MaxLength(200, {
    message: "La etiqueta no puede tener más de 200 caracteres.",
  })
  label!: string;

  @IsInt({ message: "El aumento debe ser un número entero de centavos." })
  @Min(0, { message: "El aumento no puede ser negativo." })
  priceDeltaCents!: number;
}

// ProductOptionGroupInputDto = un grupo de opciones que cambian el precio (Técnica, Tamaño, Ubicaciones...).
export class ProductOptionGroupInputDto {
  @IsString({ message: "El nombre del grupo debe ser texto." })
  @MinLength(1, { message: "Escribe el nombre del grupo." })
  @MaxLength(200, {
    message: "El nombre del grupo no puede tener más de 200 caracteres",
  })
  name!: string;

  @IsString({ message: "El tipo del grupo debe ser texto." })
  @IsIn([...PRODUCT_OPTION_GROUP_TYPES], {
    message: "Tipo de grupo no válido. Usa SINGLE, MULTIPLE, BOOLEAN o TEXT.",
  })
  type!: ProductOptionGroupType;

  @IsOptional()
  @IsBoolean({ message: "required debe ser verdadero o falso." })
  required?: boolean;

  @IsArray({ message: "Las opciones del grupo deben ser una lista." })
  @ValidateNested({ each: true })
  @Type(() => ProductOptionInputDto)
  @ArrayMaxSize(100, {
    message: "El grupo no puede tener más de 100 opciones.",
  })
  options!: ProductOptionInputDto[];
}
