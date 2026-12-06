import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { ProductEntity } from "./product.entity.js";
import type { ProductEntity as ProductEntityType } from "./product.entity.js";

export type StockAlertStatus = "ACTIVA" | "RESUELTA";
export const STOCK_ALERT_STATUSES: readonly StockAlertStatus[] = [
  "ACTIVA",
  "RESUELTA",
] as const;

/**
 * StockAlertEvent - una alerta de stock disparada
 *
 * Se crea UNA por producto mientras siga activa, tras cada cambio de stock,
 * si la alerta esta habilitada, el stock cruza el umbral y no hay evento ACTIVA para ese producto,
 * se crea uno nuevo con el stock y el umbral del momento.
 * Resolverla (POST.../resolve)
 * pone 'status' = resuelta y resolvedAt; si el stock vuelve a cruzar el umbral despues, se crea otro evento.
 */
@Entity("stock_alert_events")
export class StockAlertEventEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => ProductEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "productId" })
  product!: ProductEntityType;

  @Column({ type: "uuid", name: "product_id" })
  productId!: string;

  @Column({ type: "int", name: "stock_at_alert" })
  stockAtAlert!: number;

  @Column({ type: "int", name: "threshold" })
  threshold!: number;

  @Column({ type: "varchar", length: 20, default: "ACTIVA" })
  status!: StockAlertStatus;

  @Column({ type: "timestamptz", name: "resolvedAt", nullable: true })
  resolvedAt!: Date | null;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;
}
