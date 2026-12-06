import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { CashMovementEntity } from "./cash-movement.entity.js";
import type { CashMovementEntity as CashMovementEntityType } from "./cash-movement.entity.js";

export type CashSessionStatus = "ABIERTA" | "CERRADA";
export type CashClosingType = "DIARIO" | "SEMANAL" | "MENSUAL";

export const CASH_CLOSING_TYPES: readonly CashClosingType[] = [
  "DIARIO",
  "SEMANAL",
  "MENSUAL",
] as const;

/**
 * CashSession - una sesion de caja
 * Solo puede haber UNA ABIERTA a la vez (y en particulas no se puede abrir una nueva si ya hay una abierta hoy)
 * abrir con una abierta arroja error 409 conflict, 'expectedCents se calcula al cerrar:
 *  apertura + Σ INGRESO - Σ GASTO de la sesión
 * `differenceCents` = contado - esperado (negativo = faltante).
 * `closingType` dice si el cierre es DIARIO, SEMANAL o MENSUAL.
 */
@Entity("cash_sessions")
export class CashSessionEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "timestamptz", name: "opened_at" })
  openedAt!: Date;

  @Column({ type: "timestamptz", name: "closed_at", nullable: true })
  closedAt!: Date | null;

  @Column({ type: "int", name: "opening_cents" })
  openingCents!: number;

  // Monto contado fisicamente al cerrar; null muetras esta abierta
  @Column({ type: "int", nullable: true, name: "counted_cents" })
  countedCents!: number | null;

  /** Esperado según movimientos; se fija al cerrar (0 mientras está abierta). */
  @Column({ type: "int", default: 0, name: "expected_cents" })
  expectedCents!: number;

  /** counted - expected; null mientras está abierta. */
  @Column({ type: "int", nullable: true, name: "difference_cents" })
  differenceCents!: number | null;

  @Column({ type: "varchar", length: 20, default: "ABIERTA" })
  status!: CashSessionStatus;

  @Column({ type: "varchar", length: 20, nullable: true, name: "closing_type" })
  closingType!: CashClosingType | null;

  @Column({ type: "uuid", nullable: true, name: "opened_by_user_id" })
  openedByUserId!: string | null;

  @Column({ type: "uuid", nullable: true, name: "closed_by_user_id" })
  closedByUserId!: string | null;

  @OneToMany(() => CashMovementEntity, (movement) => movement.cashSession)
  movements!: CashMovementEntityType[];

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
