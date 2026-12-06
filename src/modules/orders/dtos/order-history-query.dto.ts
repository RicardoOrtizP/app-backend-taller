import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import { ORDER_STATUSES, type OrderStatus } from "../types/order.types.js";
import { PaginationQueryDto } from "../../../common/dtos/pagination.dto.js";

/** Query de `GET /api/orders/history`: por defecto status=ENTREGADO. */
export class OrderHistoryQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...ORDER_STATUSES], { message: "Estado no válido." })
  status?: OrderStatus;

  @IsOptional()
  @IsDateString(
    {},
    { message: "La fecha inicial debe ser una fecha válida (YYYY-MM-DD)." },
  )
  from?: string;

  @IsOptional()
  @IsDateString(
    {},
    { message: "La fecha final debe ser una fecha válida (YYYY-MM-DD)." },
  )
  to?: string;

  @IsOptional()
  @IsUUID("4", { message: "El cliente debe ser un UUID válido." })
  customerId?: string;

  @IsOptional()
  @IsString({ message: "La búsqueda debe ser texto." })
  @MaxLength(100, {
    message: "La búsqueda no puede tener más de 100 caracteres.",
  })
  search?: string;
}
