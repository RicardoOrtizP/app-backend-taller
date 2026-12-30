import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from "class-validator";

export class CreateCreditPaymentDto {
  @IsInt({ message: "El monto debe ser un número entero de centavos." })
  @Min(1, { message: "El monto mínimo es 1 centavo." })
  amountCents!: number;

  @IsIn(["EFECTIVO", "TRANSFERENCIA", "DEPOSITO"], {
    message: "El método debe ser EFECTIVO, TRANSFERENCIA o DEPOSITO.",
  })
  method!: "EFECTIVO" | "TRANSFERENCIA" | "DEPOSITO";

  /**
   * Cuenta destino: obligatoria en TRANSFERENCIA/DEPOSITO (debe
   * existir y estar activa) y prohibida en EFECTIVO. La coherencia
   * se valida en el servicio con 422 en `bankAccountId`.
   */
  @IsOptional()
  @IsUUID("4", { message: "La cuenta destino debe ser un UUID válido." })
  bankAccountId?: string;

  @IsOptional()
  @IsString({ message: "La nota debe ser texto." })
  @MaxLength(300, { message: "La nota no puede tener más de 300 caracteres." })
  note?: string;
}
