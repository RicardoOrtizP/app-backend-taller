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
 * La devolución que acompaña a una cancelación. El monto es editable
 * con tope en lo ya pagado (anticipo + abonos, o anticipo +
 * parcialidades en crédito; lo valida el servicio con 422). Monto
 * mayor que 0 exige método, y la cuenta sigue la misma coherencia
 * que un abono. Monto 0 = cancelar sin devolver nada (no se registra
 * devolución ni movimiento de caja).
 */
export class CancelOrderRefundDto {
  @IsInt({
    message: "El monto de la devolución debe ser un número entero de centavos.",
  })
  @Min(0, { message: "El monto de la devolución no puede ser negativo." })
  amountCents!: number;

  @IsOptional()
  @IsIn([...DEPOSIT_METHODS], {
    message: "El método debe ser EFECTIVO, TRANSFERENCIA o DEPOSITO.",
  })
  method?: DepositMethod;

  /** Cuenta de la que sale la devolución: obligatoria en TRANSFERENCIA/DEPOSITO, prohibida en EFECTIVO. */
  @IsOptional()
  @IsUUID("4", { message: "La cuenta debe ser un UUID válido." })
  bankAccountId?: string;

  @IsOptional()
  @IsString({ message: "La referencia debe ser texto." })
  @MaxLength(100, { message: "La referencia no puede superar 100 caracteres." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  reference?: string;
}
