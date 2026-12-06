import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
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

  @IsOptional()
  @IsString({ message: "La nota debe ser texto." })
  @MaxLength(300, { message: "La nota no puede tener más de 300 caracteres." })
  note?: string;
}
