import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { CreditEntity } from "./credit.entity.js";
import type { CreditEntity as CreditEntityType } from "./credit.entity.js";

export type CreditPaymentMethod = "EFECTIVO" | "TRANSFERENCIA" | "DEPOSITO";

/**
 * CreditPayment - un abono a un credito. Si el metodo es efectivo y hay una sesion de caja Abierta, se crea automaticamente un CASHMOVEMENT
 * ingreso enlazado 'cash.service' si no hay caja abierta, el pago se registra igual y la respuesta lleva el aviso
 * cashSessionMissing true, (no falla el abono por la caja)
 */
@Entity("credit_payments")
export class CreditPaymentEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => CreditEntity, (credit) => credit.payments, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "credit_id" })
  credit!: CreditEntityType;

  @Column({ type: "uuid", name: "credit_id" })
  creditId!: string;

  @Column({ type: "int", name: "amount_cents" })
  amountCents!: number;

  @Column({ type: "varchar", length: 20 })
  method!: CreditPaymentMethod;

  @Column({
    type: "timestamptz",
    default: () => "CURRENT_TIMESTAMP",
    name: "paid_at",
  })
  paidAt!: Date;

  //   @Column({ type: 'varchar', length: 300, nullable: true })
  //   note!: string | null;

  @Column({ type: "uuid", nullable: true, name: "created_by_user_id" })
  createdByUserId!: string | null;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;
}
