/**
 * ProductVariant - una variante de un producto del catalogo
 *
 * Una variante es una combinacion de atributos con su propio stock:
 * ej. { color: 'blanca' talla: 'M'} los stributos son libres (cada articulo define los suyos:
 * Color, Talla, Tamaño...) y por eso van en un JSON y no en columna fijas: añadir, linea mañana no pide cambiar la tabla
 * El precio NO vive aquí: el precio es del artículo (`priceCents`
 * del producto). La variante solo decide CUÁL stock se descuenta
 * cuando el pedido elija esa combinación (eso llega con la
 * integración de pedidos; aquí el catálogo solo registra las
 * variantes).
 *
 * `sortOrder` guarda el orden en que el admin capturó las variantes,
 * para que el detalle las devuelva siempre en el mismo orden: la
 * fecha de creación no sirve, porque varias filas del mismo guardado
 * comparten el mismo instante.
 */

import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { ProductEntity } from "./product.entity.js";
import type { ProductEntity as ProductEntityType } from "./product.entity.js";
@Entity("product_variants")
export class ProductVariantEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @ManyToOne(() => ProductEntity, (product) => product.variants, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "product_id" })
  product!: ProductEntityType;

  @Column({ type: "uuid", name: "product_id" })
  productId!: string;

  // Atribustos de la combinación, ej. { Color, Talla }
  @Column({ type: "simple-json" })
  attributes!: Record<string, string>;

  @Column({ type: "int", default: 0 })
  stock!: number;

  @Column({ type: "int", default: 0, name: "sort_order" })
  sortOrder!: number;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
