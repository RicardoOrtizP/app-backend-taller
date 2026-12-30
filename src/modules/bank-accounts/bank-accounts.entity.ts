import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

@Entity({ name: "bank_accounts" })
export class BankAccountEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  /** Titular de la cuenta, ej. "Richard A&B Prints". Con trim al guardar. */
  @Column({ type: "varchar", length: 120, name: "holder_name" })
  holderName!: string;

  /** Terminación de la cuenta: solo dígitos, de 3 a 10. Nunca el número completo. */
  @Column({ type: "varchar", length: 10, name: "account_ending" })
  accountEnding!: string;

  /** false = ya no se ofrece como cuenta destino (no se borra). */
  @Column({ type: "boolean", default: true, name: "is_active" })
  isActive!: boolean;

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;
}
