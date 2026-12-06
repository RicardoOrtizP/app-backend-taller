import { IsIn, IsInt, Min } from "class-validator";
import {
  CASH_CLOSING_TYPES,
  type CashClosingType,
} from "../entities/cash-session.entity.js";

export class CloseCashDto {
  @IsInt({ message: "El monto contado debe ser un número entero de centavos." })
  @Min(0, { message: "El monto contado no puede ser negativo." })
  countedCents!: number;

  @IsIn([...CASH_CLOSING_TYPES], {
    message: "El tipo de cierre debe ser DIARIO, SEMANAL o MENSUAL.",
  })
  closingType!: CashClosingType;
}
