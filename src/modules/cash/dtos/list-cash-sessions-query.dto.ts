import { IsDateString, IsIn, IsOptional } from "class-validator";
import { PaginationQueryDto } from "../../../common/dtos/pagination.dto.js";
import {
  CASH_CLOSING_TYPES,
  type CashClosingType,
} from "../entities/cash-session.entity.js";

export class ListCashSessionsQueryDto extends PaginationQueryDto {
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
  @IsIn([...CASH_CLOSING_TYPES], {
    message: "El tipo de cierre debe ser DIARIO, SEMANAL o MENSUAL.",
  })
  closingType?: CashClosingType;
}
