import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";
import type { OrderPaymentMethod } from "./order-payment.entity.js";

@Entity("order_refunds")
export class OrderRefundEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Index()
  @Column({ type: "uuid", name: "order_id" })
  orderId!: string;

  /** Monto devuelto en centavos enteros, > 0 y nunca mayor que lo pagado. */
  @Column({ type: "int", name: "amount_cents" })
  amountCents!: number;

  @Column({ type: "varchar", length: 20, nullable: true })
  method!: OrderPaymentMethod | null;

  /** Cuenta de la que salió la devolución (solo TRANSFERENCIA/DEPOSITO); null en efectivo. Sin FK a propósito. */
  @Column({ type: "uuid", nullable: true, name: "bank_account_id" })
  bankAccountId!: string | null;

  /** Foto de la cuenta al registrar la devolución: "Titular ····4821". */
  @Column({
    type: "varchar",
    length: 160,
    nullable: true,
    name: "bank_account_label",
  })
  bankAccountLabel!: string | null;

  /** Referencia/folio de la transferencia o depósito de la devolución, si se capturó. */
  @Column({ type: "varchar", length: 100, nullable: true })
  reference!: string | null;

  @Column({ type: "uuid", name: "created_by_user_id" })
  createdByUserId!: string;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;
}
