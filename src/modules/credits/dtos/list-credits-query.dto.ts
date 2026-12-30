import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import {
  CREDIT_STATUS_FILTERS,
  CREDIT_STATUSES,
  type CreditStatus,
  type CreditStatusFilter,
} from "../entities/credit.entity.js";
import { PaginationQueryDto } from "../../../common/dtos/pagination.dto.js";
import { IsCalendarDate } from "../../../common/utils/dates.js";
/*
export class ListCreditsQueryDto extends PaginationQueryDto {

  @IsOptional()
  @IsIn([...CREDIT_STATUS_FILTERS], { message: "Estado de crédito no válido." })
  status?: CreditStatusFilter;

  @IsOptional()
  @IsString({ message: "La búsqueda debe ser texto." })
  @MaxLength(100, {
    message: "La búsqueda no puede tener más de 100 caracteres.",
  })
  search?: string;
}*/

/** Columnas por las que se puede ordenar el listado de créditos. */
export const CREDIT_SORT_FIELDS = ["createdAt", "customerName"] as const;

/** CreditSortBy = campo de orden: fecha de creación o nombre del cliente. */
export type CreditSortBy = (typeof CREDIT_SORT_FIELDS)[number];

/** CreditSortOrder = dirección del orden. */
export type CreditSortOrder = "ASC" | "DESC";

/**
 * Query de `GET /api/credits` y `GET /api/credits/by-customer`:
 * paginación + estado + búsqueda + orden + rango de fechas, todo
 * opcional. Sin parámetros nuevos, la respuesta es la de siempre
 * (ver los defaults de `sortBy`/`sortOrder` abajo).
 */
export class ListCreditsQueryDto extends PaginationQueryDto {
  /**
   * Estado derivado: AL_CORRIENTE | VENCIDO | SALDADO. Por
   * compatibilidad también acepta los guardados viejos
   * PENDIENTE | PARCIAL (filtran por la columna interna).
   */
  @IsOptional()
  @IsIn([...CREDIT_STATUS_FILTERS], { message: "Estado de crédito no válido." })
  status?: CreditStatusFilter;

  /** Busca por nombre/teléfono del cliente o folio del pedido. */
  @IsOptional()
  @IsString({ message: "La búsqueda debe ser texto." })
  @MaxLength(100, {
    message: "La búsqueda no puede tener más de 100 caracteres.",
  })
  search?: string;

  /**
   * Por qué se ordena: `createdAt` (fecha de creación del crédito)
   * o `customerName` (nombre del cliente). Default: `createdAt`,
   * el orden que ya traía el listado.
   *
   * OJO: aquí NO lleva inicializador a propósito. El default de
   * `sortOrder` depende de este campo (fecha DESC, cliente ASC),
   * así que el servicio necesita saber si el cliente mandó cada
   * parámetro o no; los defaults se resuelven en
   * `resolveCreditListQuery` (credits.service.ts).
   */
  @IsOptional()
  @IsIn([...CREDIT_SORT_FIELDS], {
    message: "Solo se puede ordenar por createdAt o customerName.",
  })
  sortBy?: CreditSortBy;

  /**
   * Dirección del orden. Default según `sortBy` cuando no se manda:
   * `createdAt` -> `DESC` (el más reciente primero, como siempre) y
   * `customerName` -> `ASC` (A→Z, lo natural al ordenar por nombre).
   */
  @IsOptional()
  @IsIn(["ASC", "DESC"], { message: "El orden debe ser ASC o DESC." })
  sortOrder?: CreditSortOrder;

  /**
   * Fecha inicial (YYYY-MM-DD) sobre la creación del crédito,
   * inclusiva desde la medianoche LOCAL del día. Opcional: sin
   * `from` no hay límite inferior. Si `from > to`, 400 (como el
   * dashboard).
   */
  @IsOptional()
  @IsCalendarDate({
    message: "La fecha inicial debe ser una fecha válida (YYYY-MM-DD).",
  })
  from?: string;

  /**
   * Fecha final (YYYY-MM-DD) sobre la creación del crédito,
   * inclusiva hasta el fin del día LOCAL. Opcional: sin `to` no
   * hay límite superior.
   */
  @IsOptional()
  @IsCalendarDate({
    message: "La fecha final debe ser una fecha válida (YYYY-MM-DD).",
  })
  to?: string;
}
