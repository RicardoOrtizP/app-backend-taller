import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { CashSessionEntity } from "./cash-session.entity.js";
import type { CashSessionEntity as CashSessionEntityType } from "./cash-session.entity.js";

export type CashMovementType = "INGRESO" | "GASTO";
export type CashPaymentMethod = "EFECTIVO" | "TRANSFERENCIA" | "DEPOSITO";

/**
 * CashMovement - un movimiento dentro de una sesión de caja.
 *
 * INGRESO: anticipo en efectivo, abono a crédito en efectivo
 * (automático, ver `credits.service`), venta cobrada en caja...
 * GASTO: salida de fondos con concepto y monto.
 * `orderId` / `creditPaymentId` enlazan el movimiento con su
 * origen cuando lo hay; los gastos manuales no llevan ninguno.
 */
@Entity("cash_movements")
export class CashMovementEntity {
  @PrimaryGeneratedColumn("uuid") id!: string;

  @ManyToOne(() => CashSessionEntity, (session) => session.movements, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "cash_session_id" })
  cashSession!: CashSessionEntityType;

  @Column({ type: "uuid", name: "cash_session_id" })
  cashSessionId!: string;

  @Column({ type: "varchar", length: 20 })
  type!: CashMovementType;

  @Column({ type: "varchar", length: 300 })
  concept!: string;

  /** Monto en centavos, siempre > 0 (el signo lo da `type`). */
  @Column({ type: "int", name: "amount_cents" })
  amountCents!: number;

  @Column({
    type: "varchar",
    length: 20,
    nullable: true,
    name: "payment_method",
  })
  paymentMethod!: CashPaymentMethod | null;

  @Column({ type: "uuid", nullable: true, name: "order_id" })
  orderId!: string | null;

  @Column({ type: "uuid", nullable: true, name: "credit_payment_id" })
  creditPaymentId!: string | null;

  @Column({ type: "uuid", nullable: true, name: "bank_account_id" })
  bankAccountId!: string | null;

  @Column({
    type: "varchar",
    length: 160,
    nullable: true,
    name: "bank_account_label",
  })
  bankAccountLabel!: string | null;

  @Column({ type: "uuid", nullable: true, name: "created_by_user_id" })
  createdByUserId!: string | null;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;
}
