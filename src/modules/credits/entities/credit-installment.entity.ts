import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { CreditEntity } from "./credit.entity.js";
import type { CreditEntity as CreditEntityType } from "./credit.entity.js";

export type CreditInstallmentStatus = "PENDIENTE" | "PAGADA" | "VENCIDA";

/**
 * CreditInstallment — una parcialidad semanal del crédito.
 * `number` es 1..weeks; `dueDate` es cada 7 días desde la creación
 * del crédito. `amountCents`: floor(total/weeks) en las primeras,
 * el resto en la última. Los abonos se aplican a la parcialidad
 * más antigua pendiente; cuando `paidCents >= amountCents` pasa a
 * PAGADA. VENCIDA se calcula al leer (dueDate pasada y pendiente),
 * no se guarda como transición.
 */
@Entity("credit_installments")
export class CreditInstallmentEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => CreditEntity, (credit) => credit.installments, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "credit_id" })
  credit!: CreditEntityType;

  @Column({ type: "uuid", name: "credit_id" })
  creditId!: string;

  @Column({ type: "int" })
  number!: number;

  @Column({ type: "timestamptz", name: "due_date" })
  dueDate!: Date;

  @Column({ type: "int", name: "amount_cents" })
  amountCents!: number;

  @Column({ type: "int", default: 0, name: "paid_cents" })
  paidCents!: number;

  @Column({ type: "varchar", length: 20, default: "PENDIENTE" })
  status!: CreditInstallmentStatus;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
