import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { ProductOptionGroupEntity } from "./product-option-group.entity.js";
import type { ProductOptionGroupEntity as ProductOptionGroupEntityType } from "./product-option-group.entity.js";

@Entity("product_options")
export class ProductOptionEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => ProductOptionGroupEntity, (group) => group.options, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "group_id" })
  group!: ProductOptionGroupEntityType;

  @Column({ type: "uuid", name: "group_id" })
  groupId!: string;

  @Column({ type: "varchar", length: 120 })
  label!: string;

  /** Aumento en centavos sobre el precio base del artículo. */
  @Column({ type: "int", default: 0, name: "price_delta_cents" })
  priceDeltaCents!: number;

  @Column({ type: "int", default: 0, name: "sort_order" })
  sortOrder!: number;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
