import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from "class-validator";
import { DEPOSIT_METHODS, type DepositMethod } from "../types/order.types.js";
import { Transform } from "class-transformer";

/**
 * Abonar a un pedido sin crédito (`POST /api/orders/:id/payments`):
 * un pago posterior al anticipo que baja el saldo. La coherencia
 * método + cuenta destino se valida en el servicio (422 con
 * `bankAccountId`): TRANSFERENCIA/DEPOSITO exigen una cuenta activa
 * existente y EFECTIVO no lleva cuenta. En un pedido a CREDITO no se
 * abona por aquí (se abona a las parcialidades) y el monto no puede
 * superar el saldo: también 422 del servicio.
 */
export class CreateOrderPaymentDto {
  @IsInt({ message: "El monto debe ser un número entero de centavos." })
  @Min(1, { message: "El monto minímo es 1 centavo." })
  amountCents!: number;

  @IsIn([...DEPOSIT_METHODS], {
    message: "El método debe ser EFECTIVO,TRANSFERENCIA o DEPOSITO.",
  })
  method!: DepositMethod;

  /** Cuenta destino: obligatoria en TRANSFERENCIA/DEPOSITO, prohibida en EFECTIVO. */
  @IsOptional()
  @IsUUID("4", { message: "La cuenta destino debe ser un UUID válido." })
  bankAccountId?: string;

  /** Referencia/folio de la transferencia o depósito, para trazabilidad. */
  @IsOptional()
  @IsString({ message: "La referencia debe ser texto." })
  @MaxLength(100, { message: "La referencia no puede superar 100 caracteres." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  reference?: string;
}
