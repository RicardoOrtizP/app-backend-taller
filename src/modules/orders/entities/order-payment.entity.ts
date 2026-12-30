import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";

export type OrderPaymentMethod = "EFECTIVO" | "TRANSFERENCIA" | "DEPOSITO";

/**
 * OrderPayment — un ABONO a un pedido sin crédito: un pago posterior
 * al anticipo que baja el saldo (`Order.balanceCents`). Los pedidos
 * a CRÉDITO no usan esta tabla: ahí se abona a las parcialidades
 * (`CreditPayment`).
 *
 * Sin llaves foráneas a `orders` ni a `bank_accounts` (mismo patrón
 * que las notificaciones con el producto): `orderId` es una referencia
 * indexada y la cuenta destino se guarda como referencia +
 * `bankAccountLabel`, la foto legible de la cuenta en ese momento
 * ("Titular ····4821"). Así, desactivar o corregir una cuenta nunca
 * reescribe el historial de a dónde entró el dinero.
 *
 * Cada abono también se registra en caja como INGRESO con su método
 * (y su cuenta si es de banco) si hay una sesión abierta; sin caja,
 * el abono se registra igual y la respuesta avisa
 * `cashSessionMissing: true`.
 */
export type OrderPaymentKind = "ABONO" | "LIQUIDACION";

@Entity("order_payments")
export class OrderPaymentEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Index()
  @Column({ type: "uuid", name: "order_id" })
  orderId!: string;

  // Monto del abono en centavos, siempre > 0 y nunca mayor que el saldo,
  @Column({ type: "int", name: "amount_cents" })
  amountCents!: number;

  @Column({ type: "varchar", length: 20 })
  method!: OrderPaymentMethod;

  @Column({ type: "varchar", length: 20, nullable: true })
  kind!: OrderPaymentKind | null;

  /** Cuenta destino (solo TRANSFERENCIA/DEPOSITO); null en efectivo. Sin FK a propósito. */
  @Column({ type: "uuid", nullable: true, name: "bank_account_id" })
  bankAccountId!: string | null;

  /** Foto de la cuenta destino al registrar el abono: "Titular ····4821". */
  @Column({
    type: "varchar",
    length: 160,
    nullable: true,
    name: "bank_account_label",
  })
  bankAccountLabel!: string | null;

  /** Referencia/folio de la transferencia o depósito, si el operador la capturó. */
  @Column({ type: "varchar", length: 100, nullable: true })
  reference!: string | null;

  @Column({ type: "uuid", name: "created_by_user_id" })
  createdByUserId!: string;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;
}
