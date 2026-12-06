import { IsInt, Min } from "class-validator";

export class OpenCashDto {
  @IsInt({ message: "El monto inicial debe ser un número entero de centavos." })
  @Min(0, { message: "El monto inicial no puede ser negativo." })
  openingCents!: number;
}
