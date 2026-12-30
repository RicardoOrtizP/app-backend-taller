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
import { ProductEntity } from "./product.entity.js";
import type { ProductEntity as ProductEntityType } from "./product.entity.js";
import { ProductOptionEntity } from "./product-option.entity.js";
import type { ProductOptionEntity as ProductOptionEntityType } from "./product-option.entity.js";

export type ProductOptionGroupType = "SINGLE" | "MULTIPLE" | "BOOLEAN" | "TEXT";

export const PRODUCT_OPTION_GROUP_TYPES: readonly ProductOptionGroupType[] = [
  "SINGLE",
  "MULTIPLE",
  "BOOLEAN",
  "TEXT",
] as const;

/**
 * ProductOptionGroup — un grupo de opciones que cambian el precio
 * de un artículo del catálogo. Los grupos se definen EN EL CATÁLOGO
 * (no hardcodeados): un artículo nuevo define sus propios grupos sin
 * tocar código.
 *
 * Tipos:
 * - SINGLE: el cliente elige UNA opción (ej. Técnica: Sublimado / Vinil / DTF).
 * - MULTIPLE: puede elegir VARIAS (ej. Ubicaciones: Frente / Espalda / Mangas).
 * - BOOLEAN: sí o no (ej. Empaque regalo). Lleva exactamente una opción.
 * - TEXT: escribe un texto (ej. Texto personalizado). Lleva exactamente
 *   una opción y su aumento aplica solo si el cliente escribe algo.
 */

@Entity("product_option_groups")
export class ProductOptionGroupEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => ProductEntity, (product) => product.optionGroups, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "product_id" })
  product!: ProductEntityType;

  @Column({ type: "uuid", name: "product_id" })
  productId!: string;

  @Column({ type: "varchar", length: 120 })
  name!: string;

  @Column({ type: "varchar", length: 20 })
  type!: ProductOptionGroupType;

  @Column({ type: "boolean", default: false })
  required!: boolean;

  @Column({ type: "int", default: 0, name: "sort_order" })
  sortOrder!: number;

  @OneToMany(() => ProductOptionEntity, (option) => option.group, {
    cascade: true,
  })
  options!: ProductOptionEntityType[];

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
