import { IsBoolean, IsIn, IsInt, IsOptional, Min } from "class-validator";
import {
  ALERT_OPERATORS,
  type AlertOperator,
} from "../entities/product.entity.js";

export class AlertConfigDto {
  @IsOptional()
  @IsInt({ message: "El umbral de alerta debe ser un número entero." })
  @Min(0, { message: "El umbral de alerta no puede ser negativo." })
  alertThreshold?: number;

  @IsOptional()
  @IsBoolean({ message: "alertEnabled debe ser verdadero o falso." })
  alertEnabled?: boolean;

  @IsOptional()
  @IsIn([...ALERT_OPERATORS], { message: "Operador de alerta no válido." })
  alertOperator?: AlertOperator;
}
