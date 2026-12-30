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
  BalancePaymentMethod,
  Channel,
  DepositMethod,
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
  /**
   * Método con el que se pagó el anticipo (EFECTIVO, TRANSFERENCIA o
   * DEPOSITO), ya resuelto al crear. Es LIBRE: no depende del tipo de
   * pago (solo crédito o contado importa); si no viene, se resuelve
   * por defecto EFECTIVO→EFECTIVO y TRANSFERENCIA→TRANSFERENCIA. Null
   * sin anticipo, y también en un pedido a CRÉDITO cuyo anticipo no
   * trae método (no se registra solo en caja, retrocompatible). Los
   * pedidos creados antes de esta columna quedan en null.
   */
  @Column({
    type: "varchar",
    length: 20,
    nullable: true,
    name: "deposit_method",
  })
  depositMethod!: DepositMethod | null;

  /**
   * Cuenta destino del anticipo cuando se pagó por transferencia o
   * depósito. Sin FK a `bank_accounts` a propósito (mismo patrón que
   * abonos y devoluciones): es una referencia y la etiqueta foto de
   * abajo conserva a qué cuenta entró el dinero aunque la cuenta se
   * corrija o se desactive después. Null en efectivo o sin anticipo.
   */
  @Column({ type: "uuid", nullable: true, name: "deposit_bank_account_id" })
  depositBankAccountId!: string | null;

  /** Foto de la cuenta destino del anticipo: "Titular ····4821". */
  @Column({
    type: "varchar",
    length: 160,
    nullable: true,
    name: "deposit_bank_account_label",
  })
  depositBankAccountLabel!: string | null;

  // Saldo pendiente total - anticipo - pagos. Se recalcula al pagar
  @Column({ type: "int", default: 0, name: "balance_cents" })
  balanceCents!: number;

  /** Referencia/folio de la transferencia con la que se liquidó el saldo
   *  al entregar por el camino LEGADO (solo pago TRANSFERENCIA con
   *  confirmTransfer). Opcional: la confirmación vale sin referencia,
   *  pero guardarla deja trazabilidad del pago en la orden. El cobro
   *  nuevo con método libre guarda su referencia en `balanceReference`,
   *  no aquí, para no mezclar los dos caminos. */
  @Column({ type: "varchar", length: 100, nullable: true })
  transferReference!: string | null;

  /**
   * Cobro del saldo a la entrega con método libre
   * (`balancePaymentMethod` de `PATCH /:id/status`): método, cuenta
   * destino (sin FK, mismo patrón que el anticipo), su etiqueta foto,
   * el monto cobrado y la referencia. Las cinco columnas se guardan
   * SOLO si el cobro se concretó (el saldo quedó en 0); si el cobro
   * en efectivo no se pudo registrar por falta de caja, quedan en
   * null y el saldo sigue pendiente. Null también en pedidos
   * entregados por el camino legado (collectBalance/confirmTransfer),
   * sin cobrar, a crédito o creados antes de estas columnas. El
   * dashboard usa `balanceCollectedCents` para contar el cobro de
   * banco una sola vez por fecha de entrega.
   */
  @Column({ type: "varchar", length: 20, nullable: true })
  balancePaymentMethod!: BalancePaymentMethod | null;

  @Column({ type: "uuid", nullable: true })
  balanceBankAccountId!: string | null;

  /** Foto de la cuenta destino del cobro a entrega: "Titular ····4821". */
  @Column({ type: "varchar", length: 160, nullable: true })
  balanceBankAccountLabel!: string | null;

  /** Monto del saldo cobrado a la entrega, en centavos. */
  @Column({ type: "int", nullable: true })
  balanceCollectedCents!: number | null;

  /** Referencia/folio del cobro a entrega (balanceReference del DTO). */
  @Column({ type: "varchar", length: 100, nullable: true })
  balanceReference!: string | null;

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
