import type { EntityManager } from "typeorm";
import { NotFoundError, ValidationError } from "../../errors/http-errors.js";
import { BankAccountEntity } from "./bank-accounts.entity.js";
import type {
  CreateBankAccountDto,
  ListBankAccountsQueryDto,
  UpdateBankAccountDto,
} from "./bank-accounts.dto.js";
import { AppDataSource } from "../../config/data-source.js";

// Cuenta bancaria tal como la ve en el panel
export interface PublicBankAccount {
  id: string;
  holderName: string;
  accountEnding: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// toPublicBankAccount = convertir cuenta a pública: arma la forma que ve el panel de una cuenta bancaria.
export function toPublicBankAccount(
  account: BankAccountEntity,
): PublicBankAccount {
  return {
    id: account.id,
    holderName: account.holderName,
    accountEnding: account.accountEnding,
    isActive: account.isActive,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

// bankAccountLabel = etiqueta de la cuenta: la foto legible que se
// guarda en abonos, devoluciones y movimientos de caja, ej.
// "Richard A&B Prints ····4821". Es una FOTO: si mañana se corrige el
// titular o se desactiva la cuenta, los registros viejos siguen
// mostrando a qué cuenta entró (o de cuál salió) el dinero ese día.
export function bankAccountLabel(
  account: Pick<BankAccountEntity, "holderName" | "accountEnding">,
): string {
  return `${account.holderName} ····${account.accountEnding}`;
}

function bankAccounts(manager?: EntityManager) {
  return manager
    ? manager.getRepository(BankAccountEntity)
    : AppDataSource.getRepository(BankAccountEntity);
}

/**
 * Duplicado exacto ACTIVO: otra cuenta activa con el mismo titular
 * (sin distinguir mayúsculas ni espacios de los extremos) y la misma
 * terminación. Dos cuentas inactivas iguales no estorban, y una
 * activa + una inactiva tampoco: lo que se evita es ofrecer dos
 * veces la misma cuenta destino en el panel. 422 por campo.
 */
// assertNoActiveDuplicate = verificar que no haya duplicado activo: lanza 422 si otra cuenta activa ya tiene el mismo titular y terminación.
async function assertNoActiveDuplicate(
  holderName: string,
  accountEnding: string,
  excludeId?: string,
): Promise<void> {
  const normalizedHolder = holderName.trim().toLowerCase();
  const actives = await bankAccounts().find({ where: { isActive: true } });
  const duplicate = actives.some(
    (account) =>
      account.id !== excludeId &&
      account.accountEnding === accountEnding &&
      account.holderName.trim().toLowerCase() === normalizedHolder,
  );
  if (duplicate) {
    const message =
      "Ya existe una cuenta activa con ese titular y esa terminación.";
    throw new ValidationError("Revisa los datos del formulario.", {
      holderName: message,
      accountEnding: message,
    });
  }
}

// listBankAccounts = listar cuentas bancarias: todas (o solo activas/inactivas con el filtro), ordenadas por titular.
export async function listBankAccounts(
  query: ListBankAccountsQueryDto,
): Promise<PublicBankAccount[]> {
  const accounts = await bankAccounts().find({
    ...(query.isActive !== undefined
      ? { where: { isActive: query.isActive } }
      : {}),
    order: { holderName: "ASC", accountEnding: "ASC", id: "ASC" },
  });
  return accounts.map(toPublicBankAccount);
}

// createBankAccount = crear cuenta bancaria: guarda titular + terminación como cuenta activa, rechazando el duplicado exacto activo.
export async function createBankAccount(
  dto: CreateBankAccountDto,
): Promise<PublicBankAccount> {
  const holderName = dto.holderName.trim();
  const accountEnding = dto.accountEnding.trim();
  await assertNoActiveDuplicate(holderName, accountEnding);
  const saved = await bankAccounts().save(
    bankAccounts().create({ holderName, accountEnding, isActive: true }),
  );
  return toPublicBankAccount(saved);
}

// updateBankAccount = actualizar cuenta bancaria: corrige titular/terminación o la activa/desactiva; 404 si no existe y 422 si el resultado duplica otra cuenta activa.
export async function updateBankAccount(
  id: string,
  dto: UpdateBankAccountDto,
): Promise<PublicBankAccount> {
  const account = await bankAccounts().findOneBy({ id });
  if (!account) throw new NotFoundError("Cuenta bancaria no encontrada.");
  // Se calcula cómo quedaría la cuenta con el cambio y se valida el
  // duplicado sobre ESE resultado (solo si quedaría activa): así
  // reactivar una cuenta que duplica a otra activa también es 422,
  // y desactivar nunca choca.
  const nextHolderName =
    dto.holderName !== undefined ? dto.holderName.trim() : account.holderName;
  const nextAccountEnding =
    dto.accountEnding !== undefined
      ? dto.accountEnding.trim()
      : account.accountEnding;
  const nextIsActive =
    dto.isActive !== undefined ? dto.isActive : account.isActive;
  if (nextIsActive) {
    await assertNoActiveDuplicate(
      nextHolderName,
      nextAccountEnding,
      account.id,
    );
  }
  account.holderName = nextHolderName;
  account.accountEnding = nextAccountEnding;
  account.isActive = nextIsActive;
  return toPublicBankAccount(await bankAccounts().save(account));
}

/** Método de un pago/devolución que puede llevar cuenta destino. */
export type BankPaymentMethod = "EFECTIVO" | "TRANSFERENCIA" | "DEPOSITO";

/** Cuenta destino ya resuelta: id + etiqueta foto, o ambos null en efectivo. */
export interface ResolvedBankAccount {
  bankAccountId: string | null;
  bankAccountLabel: string | null;
}

/**
 * Coherencia método + cuenta destino, compartida por abonos a la
 * orden, devoluciones al cancelar y pagos de crédito:
 * - TRANSFERENCIA / DEPOSITO: la cuenta destino es OBLIGATORIA y debe
 *   existir y estar ACTIVA (si falta, no existe o está inactiva → 422
 *   con `bankAccountId`).
 * - EFECTIVO: no lleva cuenta (el dinero entró a la gaveta, no al
 *   banco); si viene `bankAccountId` → 422.
 * Devuelve el id y la etiqueta foto listos para guardar en el
 * registro del pago y en su movimiento de caja. Se llama con el
 * `manager` de la transacción que registra el pago.
 */
// resolveBankAccountForPayment = resolver cuenta destino del pago: valida que transferencia/depósito traigan cuenta activa y que el efectivo no traiga ninguna, y devuelve id + etiqueta foto.
export async function resolveBankAccountForPayment(
  manager: EntityManager,
  method: BankPaymentMethod,
  bankAccountId: string | null | undefined,
): Promise<ResolvedBankAccount> {
  if (method === "EFECTIVO") {
    if (bankAccountId) {
      throw new ValidationError("Revisa los datos del formulario.", {
        bankAccountId: "Un pago en efectivo no lleva cuenta destino.",
      });
    }
    return { bankAccountId: null, bankAccountLabel: null };
  }
  if (!bankAccountId) {
    throw new ValidationError("Revisa los datos del formulario.", {
      bankAccountId:
        "Indica la cuenta destino de la transferencia o el depósito.",
    });
  }
  const account = await bankAccounts(manager).findOneBy({ id: bankAccountId });
  if (!account) {
    throw new ValidationError("Revisa los datos del formulario.", {
      bankAccountId: "La cuenta destino no existe.",
    });
  }
  if (!account.isActive) {
    throw new ValidationError("Revisa los datos del formulario.", {
      bankAccountId:
        "La cuenta destino está inactiva; elige una cuenta activa.",
    });
  }
  return {
    bankAccountId: account.id,
    bankAccountLabel: bankAccountLabel(account),
  };
}
