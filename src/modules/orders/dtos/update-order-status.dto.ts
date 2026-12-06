import { IsBoolean, IsIn, IsOptional, IsString } from "class-validator";
import { ORDER_STATUSES, type OrderStatus } from "../types/order.types.js";

/** Cambiar el estado: el valor se valida contra la lista de estados; la transición, en el servicio. */
export class UpdateOrderStatusDto {
  @IsString({ message: "El estado debe ser texto." })
  @IsIn([...ORDER_STATUSES], { message: "Estado no válido." })
  status!: OrderStatus;

  @IsOptional()
  @IsBoolean({ message: "collectBalance debe ser verdadero o falso." })
  collectBalance?: boolean;
}
