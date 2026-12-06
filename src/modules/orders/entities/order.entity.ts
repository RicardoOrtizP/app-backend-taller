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
import { CustomerEntity } from "../../customers/entities/customer.entity.js";
import type { CustomerEntity as CustomerEntityType } from "../../customers/entities/customer.entity.js";
import type {
  Channel,
  DiscountType,
  OrderStatus,
  PaymentType,
  ReferenceSource,
} from "../types/order.types.js";
import { OrderItemEntity } from "./order-item.entity.js";
import type { OrderItemEntity as OrderItemEntityType } from "./order-item.entity.js";

@Entity("orders")
export class OrderEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "varchar", length: 30, unique: true })
  folio!: string;

  @ManyToOne(() => CustomerEntity, (customer) => customer.orders, {
    onDelete: "RESTRICT",
  })
  @JoinColumn({ name: "customer_id" })
  customer!: CustomerEntityType;

  @Column({ type: "uuid", name: "customer_id" })
  customerId!: string;

  @Column({ type: "varchar", length: 20 })
  channel!: Channel;

  @Column({ type: "varchar", length: 20 })
  status!: OrderStatus;

  // Fehca de entrega prevista (date, sin hora)
  @Column({
    type: "timestamptz",
    nullable: true,
    name: "expected_delivery_date",
  })
  expectedDeliveryDate!: string | null;

  // Se fija automaticamente al pasar a estatus entregado
  @Column({ type: "timestamptz", nullable: true, name: "delivered_at" })
  deliveredAt!: Date | null;

  @Column({
    type: "varchar",
    length: 20,
    default: "SIN_REFERENCIA",
    name: "reference_source",
  })
  referenceSource!: ReferenceSource;

  @Column({
    type: "varchar",
    length: 20,
    default: "EFECTIVO",
    name: "payment_type",
  })
  paymentType!: PaymentType;

  @Column({ type: "int", default: 0, name: "sub_total_cents" })
  subTotalCents!: number;

  @Column({
    type: "varchar",
    length: 20,
    default: "SIN_DESCUENTO",
    name: "discount_type",
  })
  discountType!: DiscountType;

  // 0-100, solo con PORCENTAJE de descuento
  @Column({ type: "int", nullable: true, name: "discount_percent" })
  discountPercent!: number | null;

  // Descuento calculado en centados (capado al subtotal)
  @Column({ type: "int", default: 0, name: "discount_cents" })
  discountCents!: number;

  // IVA 16% sobre (subtotal - descuento); 0 salvo needsInvoice
  @Column({ type: "int", default: 0, name: "iva_cents" })
  ivaCents!: number;

  // Total = subtotal - descuento + IVA
  @Column({ type: "int", default: 0, name: "total_cents" })
  totalCents!: number;

  // Anticipo pagado al crear el pedido. No puede superar el total
  @Column({ type: "int", default: 0, name: "deposit_cents" })
  depositCents!: number;

  // Saldo pendiente total - anticipo - pagos. Se recalcula al pagar
  @Column({ type: "int", default: 0, name: "balance_cents" })
  balanceCents!: number;

  @Column({ type: "boolean", default: false, name: "needs_invoice" })
  needsInvoice!: boolean;

  @Column({
    type: "varchar",
    length: 200,
    nullable: true,
    name: "billing_razon_social",
  })
  billingRazonSocial!: string | null;

  @Column({ type: "varchar", length: 20, nullable: true, name: "billing_rfc" })
  billingRfc!: string | null;

  @Column({
    type: "varchar",
    length: 120,
    nullable: true,
    name: "billing_regimen_fiscal",
  })
  billingRegimenFiscal!: string | null;

  @Column({
    type: "varchar",
    length: 120,
    nullable: true,
    name: "billing_uso_cfdi",
  })
  billingUsoCfdi!: string | null;

  @Column({ type: "varchar", length: 500, nullable: true })
  notes!: string | null;

  @Column({ type: "uuid", nullable: true, name: "created_by_user_id" })
  createdByUserId!: string | null;

  @OneToMany(() => OrderItemEntity, (item) => item.order, { cascade: true })
  items!: OrderItemEntityType[];

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
