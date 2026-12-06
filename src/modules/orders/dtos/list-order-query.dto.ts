import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";
import {
  CHANNELS,
  ORDER_STATUSES,
  type Channel,
  type OrderStatus,
} from "../types/order.types.js";
import { PaginationQueryDto } from "../../../common/dtos/pagination.dto.js";

/** Query de `GET /api/orders`: paginación + filtros, en un solo DTO. */
export class ListOrdersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...ORDER_STATUSES], { message: "Estado no válido." })
  status?: OrderStatus;

  @IsOptional()
  @IsIn([...CHANNELS], {
    message: "Canal no válido. Usa TELEGRAM, WHATSAPP o PANEL.",
  })
  channel?: Channel;

  @IsOptional()
  @IsString({ message: "La búsqueda debe ser texto." })
  @MaxLength(100, {
    message: "La búsqueda no puede tener más de 100 caracteres.",
  })
  search?: string;

  /** Filtrar por cliente. */
  @IsOptional()
  @IsUUID("4", { message: "El cliente debe ser un UUID válido." })
  customerId?: string;

  @IsOptional()
  @IsIn(["folio", "name", "status", "createdAt"], {
    message: "Solo se puede ordenar por nombre, email o fecha de registro.",
  })
  sortBy: "folio" | "name" | "status" | "createdAt" = "createdAt";

  @IsOptional()
  @IsIn(["ASC", "DESC"], { message: "El orden debe ser ASC o DESC" })
  sortOrder: "ASC" | "DESC" = "ASC";
}
