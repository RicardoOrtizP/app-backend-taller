import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { CREDIT_WEEKS_OPTIONS } from "./../../orders/types/order.types.js";
import { OrderEntity } from "../../orders/entities/order.entity.js";
import { CustomerEntity } from "../../customers/entities/customer.entity.js";
import { CreditPaymentEntity } from "./credit-payment.entity.js";
import { CreditInstallmentEntity } from "./credit-installment.entity.js";

import type { OrderEntity as OrderEntityType } from "../../orders/entities/order.entity.js";
import type { CustomerEntity as CustomerEntityType } from "../../customers/entities/customer.entity.js";
import type { CreditPaymentEntity as CreditPaymentEntityType } from "./credit-payment.entity.js";
import type { CreditInstallmentEntity as CreditInstallmentEntityType } from "./credit-installment.entity.js";
export type CreditStatus = "PENDIENTE" | "PARCIAL" | "SALDADO";

export const CREDIT_STATUSES: readonly CreditStatus[] = [
  "PENDIENTE",
  "PARCIAL",
  "SALDADO",
] as const;

export type CreditPublicStatus = "AL_CORRIENTE" | "VENCIDO" | "SALDADO";

export const CREDIT_PUBLIC_STATUSES: readonly CreditPublicStatus[] = [
  "AL_CORRIENTE",
  "VENCIDO",
  "SALDADO",
] as const;

/**
 * Valores aceptados en el filtro `?status=` del listado: los
 * derivados nuevos y, por compatibilidad, los guardados viejos
 * PENDIENTE/PARCIAL (filtran por la columna interna).
 */
export type CreditStatusFilter = CreditPublicStatus | "PENDIENTE" | "PARCIAL";
export const CREDIT_STATUS_FILTERS: readonly CreditStatusFilter[] = [
  ...CREDIT_PUBLIC_STATUSES,
  "PENDIENTE",
  "PARCIAL",
] as const;

export { CREDIT_WEEKS_OPTIONS };

/**
 * Credit — el crédito de UN pedido pagado a crédito.
 *
 * Se crea AUTOMÁTICAMENTE al crear una orden con
 * `paymentType = CREDITO`, en la misma transacción que la orden.
 * `totalCents` = total del pedido - anticipo; `paidCents` es lo
 * abonado; `pendingCents` = total - pagado.
 *
 * Plan semanal (sugerencia visual y lógica, ver README):
 * el saldo se divide en `weeks` parcialidades semanales
 * (`CreditInstallment`, una por semana, cada 7 días desde la
 * creación; las primeras llevan floor(total/weeks) y la última el
 * resto). El panel muestra al cliente con su barra de progreso
 * (pagado / total), la próxima fecha de cobro (`nextDueDate`) y el
 * monto semanal (`weeklyAmountCents`): cobrar por semana es lo
 * amigable — un monto fijo y una fecha fija cada 7 días, sin
 * cálculos mentales. Cada abono se aplica a la parcialidad más
 * antigua pendiente, así el cliente siempre ve cuál semana está
 * pagando.
 */
@Entity("credits")
export class CreditEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => OrderEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "order_id" })
  order!: OrderEntityType;

  @Column({ type: "uuid", unique: true, name: "order_id" })
  orderId!: string;

  @ManyToOne(() => CustomerEntity, { onDelete: "RESTRICT" })
  @JoinColumn({ name: "customer_id" })
  customer!: CustomerEntityType;

  @Column({ type: "uuid", name: "customer_id" })
  customerId!: string;

  /** Total a crédito = total del pedido - anticipo. */
  @Column({ type: "int", name: "total_cents" })
  totalCents!: number;

  @Column({ type: "int", default: 0, name: "paid_cents" })
  paidCents!: number;

  @Column({ type: "int", name: "pending_cents" })
  pendingCents!: number;

  @Column({ type: "varchar", length: 20, default: "PENDIENTE" })
  status!: CreditStatus;

  /** Número de semanas del plan: 1, 2, 4, 6 u 8 (default 4). */
  @Column({ type: "int", default: 1 })
  weeks!: number;

  /** Monto de cada parcialidad semanal (la última puede diferir por el resto). */
  @Column({ type: "int", name: "weekly_amount_cents" })
  weeklyAmountCents!: number;

  /** Fecha de la próxima parcialidad pendiente. */
  @Column({ type: "timestamptz", nullable: true, name: "due_date" })
  dueDate!: Date | null;

  @Column({ type: "timestamptz", nullable: true, name: "next_due_date" })
  nextDueDate!: Date | null;

  @OneToMany(() => CreditInstallmentEntity, (installment) => installment.credit)
  installments!: CreditInstallmentEntityType[];

  @OneToMany(() => CreditPaymentEntity, (payment) => payment.credit)
  payments!: CreditPaymentEntityType[];

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
