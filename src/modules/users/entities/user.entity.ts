import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import type { Role } from "../../auth/types/auth.types.js";
import { RefreshTokenEntity } from "../../auth/entities/refresh-token.entity.js";
import type { RefreshTokenEntity as RefreshTokenEntityType } from "../../auth/entities/refresh-token.entity.js";

@Entity("users")
export class UserEntity {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "varchar", length: 150 })
  name!: string;

  @Column({ type: "varchar", length: 255, unique: true })
  email!: string;

  @Column({
    type: "varchar",
    length: 255,
    select: false,
    name: "password_hash",
  })
  passwordHash!: string;

  @Column({ type: "varchar", length: 20, default: "USER" })
  role!: Role;

  @Column({ type: "boolean", default: true, name: "is_active" })
  isActive!: boolean;

  // Recuperación de contraseña se guarda solo el hash sha-256 del token que se envia por email
  @Column({
    type: "varchar",
    length: 64,
    nullable: true,
    select: false,
    name: "password_reset_token_hash",
  })
  passwordResetTokenHash!: string | null;

  @Column({
    type: "timestamptz",
    nullable: true,
    name: "password_reset_expires_at",
  })
  passwordResetExpiresAt!: Date | null;

  @OneToMany(() => RefreshTokenEntity, (token) => token.user)
  refreshTokens!: RefreshTokenEntityType[];

  @CreateDateColumn({ type: "timestamptz", name: "created_at" })
  createdAt!: Date;

  @UpdateDateColumn({ type: "timestamptz", name: "updated_at" })
  updatedAt!: Date;

  @DeleteDateColumn({ type: "timestamptz", name: "deleted_at", nullable: true })
  deletedAt!: Date;

  @Column({ type: "varchar", length: 64, nullable: true, select: false })
  emailVerificationTokenHash!: string | null;

  @Column({ type: "timestamptz", nullable: true })
  emailVerificationExpiresAt!: Date | null;

  @Column({ type: "timestamptz", nullable: true })
  emailVerifiedAt!: Date | null;

  /**
   * Quién verificó el correo A MANO (un ADMIN, desde el panel,
   * cuando el enlace por email no llega). Null si se verificó con
   * el enlace, si la cuenta es anterior a la verificación o si aún
   * no se verifica. Es el registro de auditoría de la verificación
   * manual: el «cuándo» es `emailVerifiedAt`.
   */
  @Column({ type: "uuid", nullable: true })
  emailVerifiedByUserId!: string | null;

  /**
   * Auditoría del último cambio de contraseña hecho por un ADMIN
   * (`PATCH /auth/admin/users/:id/password`, sin pedir la anterior):
   * quién lo hizo y cuándo. Null si ningún ADMIN ha puesto la
   * contraseña de esta cuenta (el cambio propio y el enlace de
   * restablecimiento no tocan estas columnas). Mismo patrón que
   * `emailVerifiedByUserId`: uuid suelto, sin llave foránea.
   */
  @Column({ type: "uuid", nullable: true })
  adminPasswordChangedByUserId!: string | null;

  @Column({ type: "timestamptz", nullable: true })
  adminPasswordChangedAt!: Date | null;
}
