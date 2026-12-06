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

export type StockMovementType =
  | "ENTRADA"
  | "SALIDA"
  | "AJUSTE"
  | "RESERVA"
  | "LIBERACION";
export const STOCK_MOVEMENT_TYPES: readonly StockMovementType[] = [
  "ENTRADA",
  "SALIDA",
  "AJUSTE",
  "RESERVA",
  "LIBERACION",
] as const;

/**
 * StockMovement - un movimiento de inventario, con signo.
 * quantityDelta lleva el signo +N en ENTRADA/LIBERACION
 * -N en SALIDA/RESERVA +- en AJUSTE (delta calculado contra el stock fijado)
 * orderId enlaza reservas/liberaciones con su pedido createdByUserId, es el staff que hizo el movimiento
 */
@Entity("stock_movements")
export class StockMovementEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => ProductEntity, { onDelete: "CASCADE" })
  @JoinColumn({ name: "productId" })
  product!: ProductEntityType;

  @Column({ type: "uuid", name: "product_id" })
  productId!: string;

  @Column({ type: "varchar", length: 20 })
  type!: StockMovementType;

  @Column({ type: "int", name: "quantity_delta" })
  quantityDelta!: number;

  @Column({ type: "varchar", length: 300, nullable: true })
  reason!: string | null;

  @Column({ type: "uuid", nullable: true })
  orderId!: string | null;

  @Column({ type: "uuid", nullable: true, name: "created_by_user_id" })
  createdByUserId!: string | null;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;
}
