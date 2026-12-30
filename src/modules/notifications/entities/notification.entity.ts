import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

/**
 * Tipo de notificación. Por ahora solo hay uno: `STOCK_SHORTAGE`
 * (faltante de stock al crear o editar un pedido). Si mañana llega
 * otro tipo, se añade aquí y la tabla no cambia: `type` es varchar.
 */
export type NotificationType = "STOCK_SHORTAGE";

/**
 * Notification - una notificacion persistente para el panel
 *
 * Hoy solo se crean por faltante de stock: cuando un pedido pide
 * más piezas de un artículo del catálogo de las que hay, el pedido
 * SÍ se crea (reserva parcial: se aparta lo que hay) y queda una
 * notificación por artículo faltante: «Faltan N X para el pedido
 * FOL…». La lista del panel muestra solo las NO leídas; «Marcar
 * como vista» pone `isRead = true` y desaparece para todos (no es
 * por usuario: es la lista del taller).
 *
 * Los datos del faltante van DENORMALIZADOS (`folio`, `productName`,
 * `variantLabel`, `message` ya armado): la notificación debe seguir
 * leyéndose igual aunque el producto se renombre o la variante se
 * borre del catálogo. Por eso `productId`/`variantId` son uuid
 * sueltos, sin llave foránea: son referencia para el panel, no una
 * relación que deba sobrevivir al catálogo.
 *
 * `readByUserId` distingue quién la marcó vista: un usuario (desde
 * el panel) o `null` cuando se resolvió sola (el faltante dejó de
 * existir al editar o cancelar el pedido).
 */

@Entity("notifications")
export class NotificationEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "varchar", length: 40, default: "STOCK_SHORTAGE" })
  type!: NotificationType;

  @Index()
  @Column({ type: "uuid", nullable: true, name: "order_id" })
  orderId!: string;

  /**Folio del pedido, copiado para mostrarlo sin cargar el pedido */
  @Column({ type: "varchar", length: 40, nullable: true })
  folio!: string;

  @Column({ type: "uuid", nullable: true, name: "product_id" })
  productId!: string;

  /** Variante que falta; null = pieza única o faltante a nivel producto. */
  @Column({ type: "uuid", nullable: true, name: "variant_id" })
  variantId!: string | null;

  /** Nombre del producto al momento del faltante (foto, no referencia viva). */
  @Column({
    type: "varchar",
    length: 120,
    name: "product_name",
    nullable: true,
  })
  productName!: string;

  /** Etiqueta de la variante, ej. «Blanca · M»; null sin variante. */
  @Column({
    type: "varchar",
    length: 300,
    nullable: true,
    name: "variant_label",
  })
  variantLabel!: string | null;

  /** Piezas que faltan para completar el pedido. */
  @Column({ type: "int", name: "missing_quantity", nullable: true })
  missingQuantity!: number;

  /** Mensaje listo para el panel: «Faltan N X (variante) para el pedido FOL…». */
  @Column({ type: "varchar", length: 500 })
  message!: string;

  /** true = ya se marcó vista (o se resolvió sola) y sale del listado. */
  @Column({ type: "boolean", default: false, name: "is_read" })
  isRead!: boolean;

  @Column({ type: "timestamptz", nullable: true, name: "read_at" })
  readAt!: Date | null;

  /** Quién la marcó vista; null = se resolvió sola (automática) o sigue sin leerse. */
  @Column({ type: "uuid", nullable: true, name: "read_by_user_id" })
  readByUserId!: string | null;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
