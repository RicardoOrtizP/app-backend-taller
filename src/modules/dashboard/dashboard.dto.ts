import { IsDateString, IsOptional } from "class-validator";

/** Query de `GET /api/dashboard/stats`: rango de fechas opcional. */
export class DashboardQueryDto {
  /**
   * Fecha inicial (YYYY-MM-DD). Opcional: por defecto, hace 29 días
   * (el periodo cubre los últimos 30 días incluido hoy).
   */
  @IsOptional()
  @IsDateString(
    {},
    { message: "La fecha inicial debe ser una fecha válida (YYYY-MM-DD)." },
  )
  from?: string;

  /** Fecha final (YYYY-MM-DD). Opcional: por defecto, hoy. */
  @IsOptional()
  @IsDateString(
    {},
    { message: "La fecha final debe ser una fecha válida (YYYY-MM-DD)." },
  )
  to?: string;
}
