import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { OrderEntity } from "./order.entity.js";
import { ProductEntity } from "../../inventory/entities/product.entity.js";
import type { OrderEntity as OrderEntityType } from "./order.entity.js";
import type { ProductEntity as ProductEntityType } from "../../inventory/entities/product.entity.js";
import type { OrderItemConfiguration } from "./../types/order.types.js";

@Entity({ name: "order_items" })
export class OrderItemEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "uuid", name: "order_id" })
  orderId!: string;

  @ManyToOne(() => OrderEntity, (order) => order.items, { onDelete: "CASCADE" })
  @JoinColumn({ name: "order_id" })
  order!: OrderEntityType;

  @Column({ type: "int" })
  position!: number;

  @Column({ type: "varchar", length: 80 })
  baseType!: string;

  /** Nombre del articulo; si no viene el igual a baseType */
  @Column({ type: "varchar", length: 120, nullable: true })
  name!: string | null;

  @Column({ type: "varchar", length: 500 })
  description!: string;

  @Column({ type: "varchar", length: 200, nullable: true })
  size!: string | null;

  @Column({ type: "varchar", length: 200, nullable: true })
  color!: string | null;

  @Column({ type: "varchar", length: 200, nullable: true })
  material!: string | null;

  @Column({ type: "int" })
  quantity!: number;

  @Column({ type: "int", nullable: true, name: "reserved_quantity" })
  reservedQuantity!: number | null;

  /** Producto del catálogo del que se toma este artículo (reserva stock). */
  @ManyToOne(() => ProductEntity, { onDelete: "SET NULL", nullable: true })
  @JoinColumn({ name: "product_id" })
  product!: ProductEntityType | null;

  @Column({ type: "uuid", nullable: true, name: "product_id" })
  productId!: string | null;

  /** Precio unitario en centavos; null = aún sin cotizar. 0 es válido (cortesía). */
  @Column({ type: "int", nullable: true, name: "unit_price_cents" })
  unitPriceCents!: number | null;

  /** quantity × unitPriceCents; null mientras no haya precio. */
  @Column({ type: "int", nullable: true, name: "subtotal_cents" })
  subtotalCents!: number | null;

  @Column({ type: "uuid", nullable: true, name: "variant_id" })
  variantId!: string | null;

  @Column({ type: "simple-json", nullable: true })
  configuration!: OrderItemConfiguration | null;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
