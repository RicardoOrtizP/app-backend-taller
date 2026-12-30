import "reflect-metadata";
import dotenv from "dotenv";
dotenv.config();
import { DataSource } from "typeorm";
import { UserEntity } from "../modules/users/entities/user.entity.js";
import { RefreshTokenEntity } from "../modules/auth/entities/refresh-token.entity.js";
import { CustomerEntity } from "../modules/customers/entities/customer.entity.js";
import { OrderEntity } from "../modules/orders/entities/order.entity.js";
import { OrderItemEntity } from "../modules/orders/entities/order-item.entity.js";
import { ProductEntity } from "../modules/inventory/entities/product.entity.js";
import { CashMovementEntity } from "../modules/cash/entities/cash-movement.entity.js";
import { CashSessionEntity } from "../modules/cash/entities/cash-session.entity.js";
import { CreditEntity } from "../modules/credits/entities/credit.entity.js";
import { CreditPaymentEntity } from "../modules/credits/entities/credit-payment.entity.js";
import { CreditInstallmentEntity } from "../modules/credits/entities/credit-installment.entity.js";
import { StockAlertEventEntity } from "../modules/inventory/entities/stock-alert-event.entity.js";
import { StockMovementEntity } from "../modules/inventory/entities/stock-movement.entity.js";
import { FolioCounterEntity } from "../modules/orders/entities/folio-counter.entity.js";
import { ProductOptionGroupEntity } from "../modules/inventory/entities/product-option-group.entity.js";
import { ProductOptionEntity } from "../modules/inventory/entities/product-option.entity.js";
import { ProductVariantEntity } from "../modules/inventory/entities/product-variant.entity.js";
import { NotificationEntity } from "../modules/notifications/entities/notification.entity.js";
import { BankAccountEntity } from "../modules/bank-accounts/bank-accounts.entity.js";
import { OrderPaymentEntity } from "../modules/orders/entities/order-payment.entity.js";
import { OrderRefundEntity } from "../modules/orders/entities/order-refund.entity.js";

// Neon/Render y casi todo Postgres gestionado exigen SSL. `pg`
// respeta el `sslmode=require` de la URL, pero el `ssl` explícito
// lo deja garantizado aunque la URL venga sin él.
const isLocalDatabase = (url: string): boolean =>
  url.includes("localhost") || url.includes("127.0.0.1") || url.includes("::1");

const connection = process.env.DATABASE_URL
  ? {
      url: process.env.DATABASE_URL,
      ...(isLocalDatabase(process.env.DATABASE_URL)
        ? {}
        : { ssl: { rejectUnauthorized: false } }),
    }
  : {
      host: String(process.env.DB_HOST),
      port: Number(process.env.DB_PORT),
      username: String(process.env.DB_USER),
      password: String(process.env.DB_PASSWORD),
      database: String(process.env.DB_NAME),
    };
// Data source de base de datos
export function createDataSource(url: string): DataSource {
  return new DataSource({
    type: "postgres",
    ...connection,
    synchronize: true,
    uuidExtension: "pgcrypto",
    logging: String(process.env.NODE_ENV) === "development" ? ["error"] : false,
    entities: [
      UserEntity,
      RefreshTokenEntity,
      CustomerEntity,
      OrderEntity,
      OrderItemEntity,
      ProductEntity,
      CashMovementEntity,
      CashSessionEntity,
      CreditEntity,
      CreditPaymentEntity,
      CreditInstallmentEntity,
      StockAlertEventEntity,
      StockMovementEntity,
      FolioCounterEntity,
      ProductOptionGroupEntity,
      ProductOptionEntity,
      ProductVariantEntity,
      NotificationEntity,
      BankAccountEntity,
      OrderPaymentEntity,
      OrderRefundEntity,
    ],
    migrations: [],
    migrationsRun: false,
  });
}

export const AppDataSource = createDataSource(
  process.env.DATABASE_URL ??
    "postgres://developer:developer@localhost:5432/taller_imprenta",
);
