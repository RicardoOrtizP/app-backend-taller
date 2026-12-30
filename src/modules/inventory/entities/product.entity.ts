import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { ProductVariantEntity } from "./product-variant.entity.js";
import type { ProductVariantEntity as ProductVariantEntityType } from "./product-variant.entity.js";
import { ProductOptionGroupEntity } from "./product-option-group.entity.js";
import type { ProductOptionGroupEntity as ProductOptionGroupEntityType } from "./product-option-group.entity.js";

export type AlertOperator = "MENOR_QUE" | "MENOR_O_IGUAL";
export const ALERT_OPERATORS: readonly AlertOperator[] = [
  "MENOR_QUE",
  "MENOR_O_IGUAL",
] as const;

@Entity("products")
export class ProductEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "varchar", length: 120, unique: true })
  name!: string;

  @Column({ type: "varchar", length: 500, nullable: true })
  description!: string | null;

  @Column({ type: "varchar", length: 60, unique: true })
  sku!: string;

  @Column({ type: "varchar", length: 80, nullable: true })
  category!: string | null;

  @Column({ type: "varchar", length: 30, default: "pieza" })
  unit!: string;

  /** Precio de venta en centavos. */
  @Column({ type: "int", default: 0, name: "price_cents" })
  priceCents!: number;

  /** Costo en centavos. */
  @Column({ type: "int", default: 0, name: "cost_cents" })
  costCents!: number;

  @Column({ type: "int", default: 0 })
  stock!: number;

  /** Stock mínimo de referencia (informativo; la alerta usa alertThreshold). */
  @Column({ type: "int", default: 0, name: "min_stock" })
  minStock!: number;

  /** Umbral que dispara la alerta de stock. */
  @Column({ type: "int", default: 0, name: "alert_threshold" })
  alertThreshold!: number;

  @Column({ type: "boolean", default: true, name: "alert_enabled" })
  alertEnabled!: boolean;

  @Column({ type: "varchar", length: 20, default: "MENOR_QUE" })
  alertOperator!: AlertOperator;

  @Column({ type: "boolean", default: true, name: "is_active" })
  isActive!: boolean;

  @OneToMany(() => ProductVariantEntity, (variant) => variant.product, {
    cascade: true,
  })
  variants!: ProductVariantEntityType[];

  @OneToMany(() => ProductOptionGroupEntity, (group) => group.product, {
    cascade: true,
  })
  optionGroups!: ProductOptionGroupEntityType[];

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
