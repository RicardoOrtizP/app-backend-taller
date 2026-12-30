import { Transform } from "class-transformer";
import { IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";
import { PaginationQueryDto } from "../../../common/dtos/pagination.dto.js";

export class ListProductsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString({ message: "La búsqueda debe ser texto." })
  @MaxLength(100, {
    message: "La búsqueda no puede tener más de 100 caracteres.",
  })
  search?: string;

  @IsOptional()
  @IsString({ message: "La categoría debe ser texto." })
  @MaxLength(80, {
    message: "La categoría no puede tener más de 80 caracteres.",
  })
  category?: string;

  /** true = solo productos con stock bajo según su configuración de alerta. */
  @IsOptional()
  @Transform(({ value }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  @IsBoolean({ message: "lowStock debe ser verdadero o falso." })
  lowStock?: boolean;

  /** true = solo activos, false = solo en pausa (temporada). */
  @IsOptional()
  @Transform(({ value }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  @IsBoolean({ message: "isActive debe ser verdadero o falso." })
  isActive?: boolean;
}
