import { IsIn, IsOptional } from "class-validator";
import {
  STOCK_ALERT_STATUSES,
  type StockAlertStatus,
} from "../entities/stock-alert-event.entity.js";
import { PaginationQueryDto } from "../../../common/dtos/pagination.dto.js";

export class ListAlertsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...STOCK_ALERT_STATUSES], { message: "Estado de alerta no válido." })
  status?: StockAlertStatus;
}
