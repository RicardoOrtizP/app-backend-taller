import { EntityManager, IsNull } from "typeorm";
import { AppDataSource } from "../../../config/data-source.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../../errors/http-errors.js";
import { UserEntity } from "../../users/entities/user.entity.js";
import type {
  AdminSetPasswordDto,
  ChangePasswordDto,
  LoginDto,
  RegisterUserDto,
  ResetPasswordDto,
} from "../dtos/auth.dto.js";
import { RefreshTokenEntity } from "../entities/refresh-token.entity.js";
import type {
  AuthResult,
  PublicUser,
  SessionMeta,
} from "../types/auth.types.js";
import { comparePassword, hashPassword } from "./password.service.js";
import {
  generateRefreshToken,
  generateResetToken,
  generateVerificationToken,
  hashToken,
  refreshTokenExpiresAt,
  resetTokenExpiresAt,
  signAccessToken,
  verificationTokenExpiresAt,
} from "./token.service.js";
import {
  buildResetUrl,
  buildVerificationUrl,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "./email.service.js";
import type {
  ResendVerificationDto,
  VerifyEmailDto,
} from "../dtos/verify-email.dto.js";
import type { UpdateMyProfileDto } from "../dtos/update-my-profile.dto.js";

export function toPublicUser(user: UserEntity): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
    emailVerifiedAt: user.emailVerifiedAt,
  };
}

// Mensajes constantes
const INVALID_SESSION_MESSAGE = "Sesión inválida. Inicia sesión de nuevo.";
const WRONG_CREDENTIALS_MESSAGE = "Correo o contraseña incorrectos.";

// Repositorios
function users() {
  return AppDataSource.getRepository(UserEntity);
}
function refreshTokens() {
  return AppDataSource.getRepository(RefreshTokenEntity);
}

async function issueSession(
  user: UserEntity,
  meta: SessionMeta,
): Promise<AuthResult> {
  const publicUser = toPublicUser(user);
  const refreshToken = generateRefreshToken();

  const refreshTokenCreated = await refreshTokens().create({
    tokenHash: hashToken(refreshToken),
    userId: user.id,
    expiresAt: refreshTokenExpiresAt(),
    userAgent: meta.userAgent ?? null,
    ip: meta.ip ?? null,
  });
  await refreshTokens().save(refreshTokenCreated);
  return {
    user: publicUser,
    accessToken: signAccessToken(publicUser),
    refreshToken: refreshToken,
  };
}

async function revokeAllSessions(
  userId: string,
  manager?: EntityManager,
): Promise<void> {
  const repo = manager
    ? manager.getRepository(RefreshTokenEntity)
    : refreshTokens();
  await repo
    .createQueryBuilder()
    .update(RefreshTokenEntity)
    .set({ revokedAt: new Date() })
    .where("userId = :userId AND revokedAt IS NULL", { userId })
    .execute();
}

// Registro publico: siempre USER, nunca recibe el rol
export async function register(
  dto: RegisterUserDto,
  meta: SessionMeta,
): Promise<AuthResult> {
  const existingUser = await users().findOneBy({ email: dto.email });
  if (existingUser) {
    // 409, y con el mismo mensaje de postgres
    throw new ConflictError("Ya existe una cuenta con ese correo.", {
      email: "Ya existe una cuenta con ese correo.",
    });
  }

  const user = await users().save(
    users().create({
      name: dto.name,
      email: dto.email,
      passwordHash: await hashPassword(dto.password),
      role: "USER",
    }),
  );
  return issueSession(user, meta);
}

export async function register2(
  dto: RegisterUserDto,
  meta: SessionMeta,
): Promise<{ message: string; email: string }> {
  const existingUser = await users().findOneBy({ email: dto.email });
  if (existingUser) {
    // 409, y con el mismo mensaje de postgres
    throw new ConflictError("Ya existe una cuenta con ese correo.", {
      email: "Ya existe una cuenta con ese correo.",
    });
  }

  const token = generateVerificationToken();
  const user = await users().save(
    users().create({
      name: dto.name,
      email: dto.email,
      passwordHash: await hashPassword(dto.password),
      role: "USER",
      emailVerificationTokenHash: hashToken(token),
      emailVerificationExpiresAt: verificationTokenExpiresAt(),
      emailVerifiedAt: null,
    }),
  );
  // await sendVerificationEmail(user.email, buildVerificationUrl(token));
  sendVerificationEmail(user.email, buildVerificationUrl(token));
  // return issueSession(user, meta);
  return {
    message:
      "Cuenta creada. Revisa tu correo y abre el enlace de verificación para poder iniciar sesión.",
    email: user.email,
  };
}

export async function login(
  dto: LoginDto,
  meta: SessionMeta,
): Promise<AuthResult> {
  // passwordHash tiene select:false hay que pedirlo explicito
  const user = await users()
    .createQueryBuilder("user")
    .addSelect("user.passwordHash")
    .addSelect("user.emailVerificationTokenHash")
    .where("user.email = :email", { email: dto.email })
    .getOne();

  // Mensaje generico a proposito no reveloa si falla el correo o contraseña
  if (!user || !user.isActive) {
    throw new UnauthorizedError(WRONG_CREDENTIALS_MESSAGE);
  }
  if (!(await comparePassword(dto.password, user.passwordHash))) {
    throw new UnauthorizedError(WRONG_CREDENTIALS_MESSAGE);
  }
  if (user.emailVerificationTokenHash && !user.emailVerifiedAt) {
    throw new UnauthorizedError(
      "Tu correo aún no está verificado. Revisa tu bandeja de entrada y abre el enlace de verificación.",
    );
  }
  return issueSession(user, meta);
}

export async function refresh(
  rawToken: string,
  meta: SessionMeta,
): Promise<AuthResult> {
  if (!rawToken) throw new UnauthorizedError(INVALID_SESSION_MESSAGE);

  const tokenHash = hashToken(rawToken);
  const stored = await refreshTokens().findOne({
    where: { tokenHash },
    relations: { user: true },
  });

  if (!stored) throw new UnauthorizedError(INVALID_SESSION_MESSAGE);

  if (stored.revokedAt) {
    // Si el token ya tiene fecha de revocacion se revoca la sesión
    await revokeAllSessions(stored.userId);
    throw new UnauthorizedError(INVALID_SESSION_MESSAGE);
  }

  // Si el token ya expiró o el usuario asociado al token no esta activo
  if (stored.expiresAt.getTime() < Date.now() || !stored.user.isActive) {
    throw new UnauthorizedError("Sesión expirada. Inicia sesión de nuevo.");
  }

  const newRefreshToken = generateRefreshToken();
  stored.revokedAt = new Date(); // establecer AHORA como fecha de revocacion del token
  stored.replacedByTokenHash = hashToken(newRefreshToken); // establecer por que token fue reemplazado
  await refreshTokens().save(stored);
  await refreshTokens().save(
    refreshTokens().create({
      tokenHash: hashToken(newRefreshToken),
      userId: stored.userId,
      expiresAt: refreshTokenExpiresAt(),
      userAgent: meta.userAgent ?? null,
      ip: meta.ip ?? null,
    }),
  );

  const publicUser = toPublicUser(stored.user);
  return {
    user: publicUser,
    accessToken: signAccessToken(publicUser),
    refreshToken: newRefreshToken,
  };
}

export async function logout(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;

  console.log("token", rawToken);
  await refreshTokens().update(
    { tokenHash: hashToken(rawToken), revokedAt: IsNull() },
    { revokedAt: new Date() },
  );
}

export async function logoutAll(userId: string): Promise<PublicUser> {
  const user = await users().findOneBy({ id: userId });
  if (!user || !user.isActive)
    throw new NotFoundError("Usuario no encontrado.");
  return toPublicUser(user);
}

export async function requestPasswordReset(email: string): Promise<void> {
  const user = await users().findOneBy({ email });
  if (!user || !user.isActive) return;

  const token = generateResetToken();
  user.passwordResetTokenHash = hashToken(token);
  user.passwordResetExpiresAt = resetTokenExpiresAt();
  await users().save(user);
  // await sendPasswordResetEmail(user.email, buildResetUrl(token));
  sendPasswordResetEmail(user.email, buildResetUrl(token));
}

export async function resetPassword(dto: ResetPasswordDto): Promise<void> {
  const tokenHash = hashToken(dto.token);
  const user = await users()
    .createQueryBuilder("user")
    .addSelect("user.passwordResetTokenHash")
    .where("user.passwordResetTokenHash = :tokenHash", { tokenHash })
    .getOne();

  if (
    !user ||
    !user.passwordResetExpiresAt ||
    user.passwordResetExpiresAt.getTime() < Date.now()
  ) {
    throw new BadRequestError(
      "El enlace de recuperación no es válido o ya expiró.",
    );
  }

  user.passwordHash = await hashPassword(dto.password);
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  await users().save(user);
  // La contraseña cambio cerrar todas las sesiónes.
  await revokeAllSessions(user.id);
}

export async function changePassword(
  userId: string,
  dto: ChangePasswordDto,
): Promise<void> {
  const user = await users()
    .createQueryBuilder("user")
    .addSelect("user.passwordHash")
    .where("user.id = :id", { id: userId })
    .getOne();
  if (!user) throw new NotFoundError("Usuario no encontrado.");
  if (!(await comparePassword(dto.currentPassword, user.passwordHash))) {
    throw new ForbiddenError("La contraseña actual no es correcta.");
  }
  if (dto.currentPassword === dto.newPassword) {
    throw new BadRequestError(
      "La nueva contraseña debe ser diferente a la actual.",
    );
  }
  user.passwordHash = await hashPassword(dto.newPassword);
  await users().save(user);
  await revokeAllSessions(user.id);
}

export async function getMe(userId: string): Promise<PublicUser> {
  const user = await users().findOneBy({ id: userId });
  if (!user || !user.isActive)
    throw new NotFoundError("Usuario no encontrado.");
  return toPublicUser(user);
}

// verifyEmail: el token se usa una sola vez; expirado o reusado -> 400.
export async function verifyEmail(
  dto: VerifyEmailDto,
): Promise<{ message: string }> {
  const tokenHash = hashToken(dto.token);
  const user = await users()
    .createQueryBuilder("user")
    .addSelect("user.emailVerificationTokenHash")
    .where("user.emailVerificationTokenHash = :tokenHash", { tokenHash })
    .getOne();
  if (
    !user ||
    !user.emailVerificationExpiresAt ||
    user.emailVerificationExpiresAt.getTime() < Date.now()
  ) {
    throw new BadRequestError(
      "El enlace de verificación no es válido o ya expiró.",
    );
  }
  user.emailVerifiedAt = new Date();
  user.emailVerificationTokenHash = null;
  user.emailVerificationExpiresAt = null;
  await users().save(user);
  return { message: "Correo verificado. Ya puedes iniciar sesión." };
}

// resendVerification: responde SIEMPRE igual (no filtra cuentas).
// Si la cuenta existe, está activa y sigue pendiente, genera un token
// nuevo (el anterior queda invalidado) y manda el correo.
export async function resendVerification(
  dto: ResendVerificationDto,
): Promise<{ message: string }> {
  const message =
    "Si el correo existe y falta verificarlo, recibirás un nuevo enlace.";
  const user = await users().findOneBy({ email: dto.email });
  if (!user || !user.isActive || user.emailVerifiedAt) return { message };
  const token = generateVerificationToken();
  user.emailVerificationTokenHash = hashToken(token);
  user.emailVerificationExpiresAt = verificationTokenExpiresAt();
  await users().save(user);
  // await sendVerificationEmail(user.email, buildVerificationUrl(token));
  sendVerificationEmail(user.email, buildVerificationUrl(token));
  return { message };
}

// updateMyProfile = actualizar MI perfil: solo el nombre del usuario
// autenticado. No recibe id por URL (el id sale del token), así que
// nadie puede editar el perfil de otro con esta ruta.
export async function updateMyProfile(
  userId: string,
  dto: UpdateMyProfileDto,
): Promise<PublicUser> {
  const user = await users().findOneBy({ id: userId });
  if (!user || !user.isActive)
    throw new NotFoundError("Usuario no encontrado.");
  user.name = dto.name;
  await users().save(user);
  return toPublicUser(user);
}

/** Respuesta de la verificación manual de correo. */
export interface VerifyEmailManuallyResult {
  message: string;
  /** true si ya estaba verificado (la llamada es idempotente). */
  alreadyVerified: boolean;
  user: PublicUser;
}
// verifyEmailManually = verificar correo a mano: un ADMIN marca la
// cuenta como verificada cuando el enlace por email no llega.
// Limpia el token de verificación (el enlace viejo deja de servir)
// y registra quién lo hizo en `emailVerifiedByUserId` (el cuándo es
// `emailVerifiedAt`). Idempotente: si ya estaba verificado, no se
// mueve la fecha ni se pisa quién lo verificó, y responde igual de
// bien. No activa cuentas desactivadas: eso es otra acción.
export async function verifyEmailManually(
  userId: string,
  adminId: string,
): Promise<VerifyEmailManuallyResult> {
  const user = await users().findOneBy({ id: userId });
  if (!user) throw new NotFoundError("Usuario no encontrado.");

  if (user.emailVerifiedAt) {
    // Ya verificado: solo se limpia un token que hubiera quedado.
    await users().update(user.id, {
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
    });
    return {
      message: "El correo ya estaba verificado.",
      alreadyVerified: true,
      user: toPublicUser(user),
    };
  }

  const verifiedAt = new Date();
  await users().update(user.id, {
    emailVerifiedAt: verifiedAt,
    emailVerifiedByUserId: adminId,
    emailVerificationTokenHash: null,
    emailVerificationExpiresAt: null,
  });
  user.emailVerifiedAt = verifiedAt;
  user.emailVerifiedByUserId = adminId;
  return {
    message: "Correo verificado manualmente. Ya puede iniciar sesión.",
    alreadyVerified: false,
    user: toPublicUser(user),
  };
}

/** Respuesta del cambio de contraseña por un ADMIN. */
export interface SetUserPasswordAsAdminResult {
  message: string;
  user: PublicUser;
}

// setUserPasswordAsAdmin = poner contraseña como ADMIN: un ADMIN
// fija la contraseña nueva de otro usuario SIN pedir la anterior
// (la olvidó y el enlace por correo no llega; se la dicta en
// persona). Misma política que el resto: 12–128 caracteres, que
// valida el DTO con 422 antes de llegar aquí. Se guarda solo el
// hash (bcrypt, el servicio de siempre), se revoca TODA sesión del
// usuario (refresh tokens) y muere cualquier enlace de
// restablecimiento pendiente, para que un enlace viejo no pise la
// contraseña recién puesta. NO verifica el correo de paso: eso es
// la otra acción, separada. Auditoría quién/cuándo: no había
// columna ni log de auditoría en el proyecto, así que queda en dos
// columnas de `users` (`adminPasswordChangedByUserId` /
// `adminPasswordChangedAt`), el mismo patrón que
// `emailVerifiedByUserId`; sin tabla nueva.
export async function setUserPasswordAsAdmin(
  userId: string,
  adminId: string,
  dto: AdminSetPasswordDto,
): Promise<SetUserPasswordAsAdminResult> {
  const user = await users().findOneBy({ id: userId });
  if (!user) throw new NotFoundError("Usuario no encontrado.");

  // El hash se calcula ANTES de abrir la transacción: bcrypt es
  // lento a propósito y no debe tener la transacción abierta.
  const passwordHash = await hashPassword(dto.newPassword);
  const changedAt = new Date();

  // Usuario + revocación de sesiones: todo o nada. Guardado parcial
  // por id, sin guardar la entidad completa cargada (ver la lección
  // de caja: guardar el padre completo puede borrar hijos recién
  // insertados). La contraseña en claro nunca se guarda ni se
  // registra en logs: solo viaja en el body de esta petición.
  await AppDataSource.transaction(async (manager) => {
    await manager.update(UserEntity, user.id, {
      passwordHash,
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
      adminPasswordChangedByUserId: adminId,
      adminPasswordChangedAt: changedAt,
    });
    await revokeAllSessions(user.id, manager);
  });

  return {
    message: "Contraseña actualizada. El usuario debe iniciar sesión de nuevo.",
    user: toPublicUser(user),
  };
}
