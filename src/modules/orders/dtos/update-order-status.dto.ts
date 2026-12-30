import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import {
  BALANCE_PAYMENT_METHODS,
  DEPOSIT_METHODS,
  ORDER_STATUSES,
  type BalancePaymentMethod,
  type DepositMethod,
  type OrderStatus,
} from "../types/order.types.js";
import { Transform } from "class-transformer";

/** Cambiar el estado: el valor se valida contra la lista de estados; la transición, en el servicio. */
export class UpdateOrderStatusDto {
  @IsString({ message: "El estado debe ser texto." })
  @IsIn([...ORDER_STATUSES], { message: "Estado no válido." })
  status!: OrderStatus;

  @IsOptional()
  @IsBoolean({ message: "collectBalance debe ser verdadero o falso." })
  collectBalance?: boolean;

  @IsOptional()
  @IsIn([...DEPOSIT_METHODS], {
    message:
      "El método de liquidación debe ser EFECTIVO, TRANSFERENCIA o DEPOSITO.",
  })
  collectMethod?: DepositMethod;

  @IsOptional()
  @IsUUID("4", {
    message: "La cuenta destino de la liquidación debe ser un UUID válido.",
  })
  collectBankAccountId?: string;

  /** confirmTransfer = confirmar que la transferencia del saldo llegó
   *  al entregar: solo aplica con status ENTREGADO + pago TRANSFERENCIA
   *  + saldo pendiente. El operador debe verificarla en la app del banco
   *  (a diferencia del efectivo, que se ve en la mano), así que el panel
   *  la manda desmarcada por defecto. Confirmada, el saldo queda en 0
   *  SIN registrar nada en caja (dinero del banco, no de la gaveta: si
   *  entrara como INGRESO inflaría el efectivo esperado del cierre).
   *  En EFECTIVO o CRÉDITO se ignora. */
  @IsOptional()
  @IsBoolean({ message: "confirmTransfer debe ser verdadero o falso." })
  confirmTransfer?: boolean;

  /** transferReference = referencia/folio de la transferencia con la que
   *  se liquidó el saldo. Opcional y solo con confirmTransfer: se guarda
   *  en la orden para trazabilidad. */
  @IsOptional()
  @IsString({ message: "La referencia de la transferencia debe ser texto." })
  @MaxLength(100, { message: "La referencia no puede superar 100 caracteres." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  transferReference?: string;

  /**
   * balancePaymentMethod = método de cobro del saldo a la entrega:
   * LIBRE en pedidos de contado (EFECTIVO o TRANSFERENCIA legado dan
   * igual): con status ENTREGADO + saldo pendiente cobra el saldo con
   * ese método y tiene prioridad sobre collectBalance/confirmTransfer.
   * En CRÉDITO se ignora (el saldo queda en el crédito), igual que hoy
   * collectBalance; sin saldo o sin entregar también se ignora. La
   * coherencia método + cuenta se valida en el servicio (422 con
   * `balanceBankAccountId`).
   */
  @IsOptional()
  @IsIn([...BALANCE_PAYMENT_METHODS], {
    message:
      "El método de cobro del saldo debe ser EFECTIVO, TRANSFERENCIA o DEPOSITO.",
  })
  balancePaymentMethod?: BalancePaymentMethod;

  /** Cuenta destino del cobro a entrega: obligatoria y activa en
   *  TRANSFERENCIA/DEPOSITO, prohibida en EFECTIVO (422 con
   *  `balanceBankAccountId`, en el servicio). Sin
   *  `balancePaymentMethod` se ignora (camino legado intacto). */
  @IsOptional()
  @IsUUID("4", {
    message: "La cuenta destino del cobro del saldo debe ser un UUID válido.",
  })
  balanceBankAccountId?: string;

  /** balanceReference = referencia/folio del cobro del saldo a la
   *  entrega. Opcional y solo con `balancePaymentMethod`: se guarda en
   *  la orden (columna `balanceReference`) si el cobro se concretó. */
  @IsOptional()
  @IsString({ message: "La referencia del cobro del saldo debe ser texto." })
  @MaxLength(100, { message: "La referencia no puede superar 100 caracteres." })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  balanceReference?: string;
}
