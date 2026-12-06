import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export class CreateCashMovementDto {
  @IsIn(["INGRESO", "GASTO"], { message: "El tipo debe ser INGRESO o GASTO." })
  type!: "INGRESO" | "GASTO";

  @IsString({ message: "El concepto debe ser texto." })
  @MinLength(1, { message: "Escribe el concepto del movimiento." })
  @MaxLength(300, {
    message: "El concepto no puede tener más de 300 caracteres.",
  })
  concept!: string;

  @IsInt({ message: "El monto debe ser un número entero de centavos." })
  @Min(1, { message: "El monto mínimo es 1 centavo." })
  amountCents!: number;

  @IsOptional()
  @IsIn(["EFECTIVO", "TRANSFERENCIA", "DEPOSITO"], {
    message: "El método de pago debe ser EFECTIVO, TRANSFERENCIA o DEPOSITO.",
  })
  paymentMethod?: "EFECTIVO" | "TRANSFERENCIA" | "DEPOSITO";

  @IsOptional()
  @IsUUID("4", { message: "El pedido debe ser un UUID válido." })
  orderId?: string;
}
