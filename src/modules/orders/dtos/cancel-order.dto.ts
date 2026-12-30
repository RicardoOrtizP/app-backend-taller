import { Type } from "class-transformer";
import { IsOptional, ValidateNested } from "class-validator";
import { CancelOrderRefundDto } from "./cancel-order-refund.dto.js";

/**
 * Cancelar un pedido (`POST /api/orders/:id/cancel`), con devolución
 * opcional de lo ya pagado. Sin objeto `refund` (o con monto 0) se
 * cancela sin devolver, igual que el camino viejo
 * `PATCH /:id/status` a CANCELADO, que sigue funcionando.
 */
export class CancelOrderDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => CancelOrderRefundDto)
  refund?: CancelOrderRefundDto;
}
