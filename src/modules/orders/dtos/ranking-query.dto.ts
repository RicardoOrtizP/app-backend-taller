import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  Max,
  Min,
} from "class-validator";

/** Query de `GET /api/orders/ranking/items`: rango de fechas obligatorio. */
// export class RankingQueryDto {
//   @IsDateString(
//     {},
//     { message: "La fecha inicial debe ser una fecha válida (YYYY-MM-DD)." },
//   )
//   from!: string;

//   @IsDateString(
//     {},
//     { message: "La fecha final debe ser una fecha válida (YYYY-MM-DD)." },
//   )
//   to!: string;

//   @IsOptional()
//   @Type(() => Number)
//   @IsInt({ message: "El límite debe ser un número entero." })
//   @Min(1, { message: "El límite mínimo es 1." })
//   @Max(100, { message: "El límite máximo es 100." })
//   limit = 10;
// }

/** Query de `GET /api/orders/ranking/items`: rango de fechas obligatorio. */
export class RankingQueryDto {
  @IsDateString(
    {},
    { message: "La fecha inicial debe ser una fecha válida (YYYY-MM-DD)." },
  )
  from!: string;

  @IsDateString(
    {},
    { message: "La fecha final debe ser una fecha válida (YYYY-MM-DD)." },
  )
  to!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "El límite debe ser un número entero." })
  @Min(1, { message: "El límite mínimo es 1." })
  @Max(100, { message: "El límite máximo es 100." })
  limit = 10;

  /**
   * onlyCustom = solo campo abierto: cuando es true, el ranking trae
   * únicamente los artículos personalizados (sin productId), es decir,
   * los que el cliente pidió por nombre y no están en el catálogo.
   * El query llega como texto ('true'/'false'): el Transform lo pasa
   * a booleano, igual que en inventory.dto.ts.
   */
  @IsOptional()
  @Transform(({ value }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  @IsBoolean({ message: "onlyCustom debe ser verdadero o falso." })
  onlyCustom?: boolean;
}
