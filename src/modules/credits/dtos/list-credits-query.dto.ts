import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import {
  CREDIT_STATUSES,
  type CreditStatus,
} from "../entities/credit.entity.js";
import { PaginationQueryDto } from "../../../common/dtos/pagination.dto.js";

export class ListCreditsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...CREDIT_STATUSES], { message: "Estado de crédito no válido." })
  status?: CreditStatus;

  /** Busca por nombre/teléfono del cliente o folio del pedido. */
  @IsOptional()
  @IsString({ message: "La búsqueda debe ser texto." })
  @MaxLength(100, {
    message: "La búsqueda no puede tener más de 100 caracteres.",
  })
  search?: string;
}
