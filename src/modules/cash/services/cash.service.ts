import type { EntityManager } from "typeorm";
import { AppDataSource } from "../../../config/data-source.js";
import {
  CashMovementEntity,
  type CashMovementType,
} from "../entities/cash-movement.entity.js";
import {
  CashSessionEntity,
  type CashClosingType,
} from "../entities/cash-session.entity.js";
import { ConflictError, NotFoundError } from "../../../errors/http-errors.js";
import { pageSkip, toPage, type Page } from "../../../common/pagination.js";
import type { OpenCashDto } from "../dtos/open-cash.dto.js";
import type { CreateCashMovementDto } from "../dtos/create-cash-movement.dto.js";
import type { CloseCashDto } from "../dtos/close-cash.dto.js";
import type { ListCashSessionsQueryDto } from "../dtos/list-cash-sessions-query.dto.js";
import { dateRangeBounds } from "../../../common/utils/date-range.js";

export interface PublicCashMovement {
  id: string;
  cashSessionId: string;
  type: string;
  concept: string;
  amountCents: number;
  paymentMethod: string | null;
  orderId: string | null;
  creditPaymentId: string | null;
  bankAccountId: string | null;
  bankAccountLabel: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface PublicCashSession {
  id: string;
  openedAt: Date;
  closedAt: Date | null;
  openingCents: number;
  countedCents: number | null;
  expectedCents: number;
  differenceCents: number | null;
  status: string;
  closingType: string | null;
  openedByUserId: string | null;
  closedByUserId: string | null;
  movements?: PublicCashMovement[];
  createdAt: Date;
  updatedAt: Date;
}

// toPublicCashMovement - convertir movimiento de caja a publico
export function toPublicCashMovement(
  m: CashMovementEntity,
): PublicCashMovement {
  return {
    id: m.id,
    cashSessionId: m.cashSessionId,
    type: m.type,
    concept: m.concept,
    amountCents: m.amountCents,
    paymentMethod: m.paymentMethod,
    orderId: m.orderId,
    creditPaymentId: m.creditPaymentId,
    bankAccountId: m.bankAccountId ?? null,
    bankAccountLabel: m.bankAccountLabel ?? null,
    createdByUserId: m.createdByUserId,
    createdAt: m.createdAt,
  };
}

// toPublicCashSession - convertir sesion de caja a publica
export function toPublicCashSession(
  session: CashSessionEntity,
  withMovements = false,
): PublicCashSession {
  return {
    id: session.id,
    openedAt: session.openedAt,
    closedAt: session.closedAt,
    openingCents: session.openingCents,
    countedCents: session.countedCents,
    expectedCents: session.expectedCents,
    differenceCents: session.differenceCents,
    status: session.status,
    closingType: session.closingType,
    openedByUserId: session.openedByUserId,
    closedByUserId: session.closedByUserId,
    ...(withMovements
      ? { movements: (session.movements ?? []).map(toPublicCashMovement) }
      : {}),
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

function sessions() {
  return AppDataSource.getRepository(CashSessionEntity);
}

// getOpenSession - obtener sesion abierta, devuelve la ABIERTA, o null si no hay ninguna
export async function getOpenSession(
  manager?: EntityManager,
  withMovements = false,
): Promise<CashSessionEntity | null> {
  const repo = manager ? manager.getRepository(CashSessionEntity) : sessions();
  return repo.findOne({
    where: { status: "ABIERTA" },
    relations: withMovements ? { movements: true } : {},
    order: { openedAt: "DESC" },
  });
}

/** Esperado de una sesión: apertura + Σ INGRESO - Σ GASTO, solo en efectivo. */
// computeExpectedCents = calcular monto esperado: apertura más ingresos
// menos gastos EN EFECTIVO de la sesión. Solo cuentan los movimientos
// con paymentMethod null (manuales viejos: efectivo físico) o
// 'EFECTIVO'. Un INGRESO por TRANSFERENCIA o DEPOSITO (p. ej. el
// anticipo de un pedido de banco, que createOrder también registra en
// caja) es dinero del banco, no de la gaveta: no debe inflar el
// esperado en vivo ni la diferencia al cierre.
export async function computeExpectedCents(
  manager: EntityManager,
  sessionId: string,
  openingCents: number,
): Promise<number> {
  const movements = await manager
    .getRepository(CashMovementEntity)
    .find({ where: { cashSessionId: sessionId } });
  return movements
    .filter((m) => m.paymentMethod == null || m.paymentMethod === "EFECTIVO")
    .reduce(
      (total, m) =>
        total + (m.type === "INGRESO" ? m.amountCents : -m.amountCents),
      openingCents,
    );
}

// getOpenSessionExpectedCents = esperado actual de la caja abierta:
// apertura + ingresos − gastos, calculado en vivo desde los
// movimientos. El campo guardado expectedCents solo se actualizaba al
// cerrar, así que leerlo directo deja al dashboard mostrando solo la
// apertura todo el día.
export async function getOpenSessionExpectedCents(): Promise<number | null> {
  const session = await getOpenSession();
  if (!session) return null;
  return computeExpectedCents(
    AppDataSource.manager,
    session.id,
    session.openingCents,
  );
}

/**Datos de un movimiento automatico de caja (ingreso o egreso) */
export interface RecordCashMovementInput {
  concept: string;
  amountCents: number;
  paymentMethod?: "EFECTIVO" | "TRANSFERENCIA" | "DEPOSITO" | null;
  orderId?: string | null;
  creditPaymentId?: string | null;
  /** Cuenta destino (transferencia/depósito): referencia + foto "Titular ····4821". */
  bankAccountId?: string | null;
  bankAccountLabel?: string | null;
  createdByUserId?: string | null;
}
/**
 * Registra un movimiento automático (INGRESO o GASTO) en la sesión
 * abierta, si la hay, dentro de la transacción que lo origina.
 * Devuelve true si se registró, false si no había caja abierta: el
 * llamador decide si eso es un aviso (`cashSessionMissing`) o un
 * error. El método se guarda tal cual: `computeExpectedCents` solo
 * cuenta el efectivo (null o EFECTIVO), así que un ingreso o egreso
 * de banco queda registrado sin tocar el efectivo esperado.
 */
// recordCashMovementIfOpen = registrar movimiento en caja si está abierta: crea el movimiento automático con su método y cuenta, o devuelve false si no hay caja.
async function recordCashMovementIfOpen(
  manager: EntityManager,
  type: "INGRESO" | "GASTO",
  input: RecordCashMovementInput,
): Promise<boolean> {
  const session = await getOpenSession(manager);
  if (!session) return false;
  const gasto = await manager.getRepository(CashMovementEntity).save(
    manager.getRepository(CashMovementEntity).create({
      cashSessionId: session.id,
      type,
      concept: input.concept,
      amountCents: input.amountCents,
      paymentMethod: input.paymentMethod ?? "EFECTIVO",
      orderId: input.orderId ?? null,
      creditPaymentId: input.creditPaymentId ?? null,
      bankAccountId: input.bankAccountId ?? null,
      bankAccountLabel: input.bankAccountLabel ?? null,
      createdByUserId: input.createdByUserId ?? null,
    }),
  );
  console.log("gasto", JSON.stringify(gasto));
  // El esperado guardado se mantiene al día: si no, queda en la
  // apertura hasta el cierre y quien lo lea (el dashboard) muestra
  // solo eso. Se recalcula desde todos los movimientos, así que un
  // solo movimiento nuevo corrige también sesiones viejas. Un
  // movimiento de banco no cambia el esperado (computeExpectedCents
  // lo ignora), pero recalcular igual mantiene la sesión consistente.
  session.expectedCents = await computeExpectedCents(
    manager,
    session.id,
    session.openingCents,
  );
  await manager
    .getRepository(CashSessionEntity)
    .save({ id: session.id, expectedCents: session.expectedCents });
  return true;
}

/**
 * Registra un Ingreso en la sesión abierta, si la hay, dentro de la transaccion que lo origina (abono a credito en efectivo).
 * Devuelve true si se registró, false si no habia caja abierta
 * el llamador decide si eso es un aviso (creditos) o un error.
 */
export async function recordCashIncomeIfOpen(
  manager: EntityManager,
  input: RecordCashMovementInput,
): Promise<boolean> {
  return recordCashMovementIfOpen(manager, "INGRESO", input);
}

/**
 * Registra un EGRESO (GASTO) en la sesión abierta, si la hay,
 * dentro de la transacción que lo origina (devolución al cancelar
 * un pedido, con su método y su cuenta si salió del banco). En
 * efectivo baja el efectivo esperado vía `computeExpectedCents`;
 * por transferencia/depósito no lo toca. Devuelve true si se
 * registró, false si no había caja abierta.
 */
// recordCashExpenseIfOpen = registrar egreso en caja si está abierta: crea el GASTO automático (devolución) o devuelve false si no hay caja.
export async function recordCashExpenseIfOpen(
  manager: EntityManager,
  input: RecordCashMovementInput,
): Promise<boolean> {
  return recordCashMovementIfOpen(manager, "GASTO", input);
}

// openCashSession - abrir sesion de caja
export async function openCashSession(
  dto: OpenCashDto,
  userId: string,
): Promise<PublicCashSession> {
  const open = await getOpenSession();
  if (open) {
    throw new ConflictError(
      "Ya hay una caja abierta. Ciérrala antes de abrir una nueva.",
    );
  }
  const session = await sessions().save(
    sessions().create({
      openedAt: new Date(),
      openingCents: dto.openingCents,
      expectedCents: dto.openingCents,
      status: "ABIERTA",
      openedByUserId: userId,
    }),
  );
  return toPublicCashSession(session);
}

// getCurrentCashSession - obtener caja actual, devuelve la sesión ABIERTA, o 404 si no hay ninguna
export async function getCurrentCashSession(): Promise<PublicCashSession> {
  const session = await getOpenSession(undefined, true);

  if (!session) throw new NotFoundError("No hay una caja abierta.");

  session.movements = [...(session.movements ?? [])].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  // Esperado en vivo, solo efectivo: corrige también sesiones cuyo
  // expectedCents guardado quedó inflado por movimientos de banco.
  session.expectedCents = await computeExpectedCents(
    AppDataSource.manager,
    session.id,
    session.openingCents,
  );
  return toPublicCashSession(session, true);
}

// createCashMovement = crear movimiento de caja: registra un INGRESO o GASTO en la caja abierta.
export async function createCashMovement(
  dto: CreateCashMovementDto,
  userId: string,
): Promise<PublicCashMovement> {
  const movement = await AppDataSource.transaction(async (manager) => {
    const session = await getOpenSession(manager);
    if (!session) {
      throw new ConflictError(
        "No hay una caja abierta. Abre la caja antes de registrar movimientos.",
      );
    }
    const created = await manager.getRepository(CashMovementEntity).save(
      manager.getRepository(CashMovementEntity).create({
        cashSessionId: session.id,
        type: dto.type,
        concept: dto.concept,
        amountCents: dto.amountCents,
        paymentMethod: dto.paymentMethod ?? null,
        orderId: dto.orderId ?? null,
        createdByUserId: userId,
      }),
    );
    // mantener el esperado guardado al dia
    session.expectedCents = await computeExpectedCents(
      manager,
      session.id,
      session.openingCents,
    );
    await manager
      .getRepository(CashSessionEntity)
      .save({ id: session.id, expectedCents: session.expectedCents });
    return created;
  });
  return toPublicCashMovement(movement);
}

// closeCashSession = cerrar sesión de caja: calcula lo esperado, compara con lo contado y cierra la sesión con su diferencia.
export async function closeCashSession(
  dto: CloseCashDto,
  userId: string,
): Promise<PublicCashSession> {
  const closed = await AppDataSource.transaction(async (manager) => {
    const session = await getOpenSession(manager);
    if (!session) {
      throw new ConflictError("No hay una caja abierta para cerrar.");
    }
    const expected = await computeExpectedCents(
      manager,
      session.id,
      session.openingCents,
    );
    session.expectedCents = expected;
    session.countedCents = dto.countedCents;
    session.differenceCents = dto.countedCents - expected;
    session.status = "CERRADA";
    session.closedAt = new Date();
    session.closingType = dto.closingType;
    session.closedByUserId = userId;
    return manager.getRepository(CashSessionEntity).save(session);
  });
  return toPublicCashSession(closed);
}

// listCashSessions = listar sesiones de caja: sesiones paginadas con filtros por fecha y tipo de cierre.
export async function listCashSessions(
  query: ListCashSessionsQueryDto,
): Promise<Page<PublicCashSession>> {
  const { page, limit, from, to, closingType } = query;
  const range = dateRangeBounds(from, to);
  const qb = sessions().createQueryBuilder("session");
  if (range.start)
    qb.andWhere("session.openedAt >= :from", { from: range.start });
  if (range.endExclusive)
    qb.andWhere("session.openedAt < :to", { to: range.endExclusive });
  if (closingType)
    qb.andWhere("session.closingType = :closingType", { closingType });
  qb.orderBy("session.openedAt", "DESC").addOrderBy("session.id", "ASC");
  const [all, total] = await qb
    .skip(pageSkip(page, limit))
    .take(limit)
    .getManyAndCount();
  return toPage(
    all.map((s) => toPublicCashSession(s)),
    total,
    page,
    limit,
  );
}

// getCashSessionById = obtener sesión de caja por id: devuelve una sesión con todos sus movimientos, o 404.
export async function getCashSessionById(
  id: string,
): Promise<PublicCashSession> {
  const session = await sessions().findOne({
    where: { id },
    relations: { movements: true },
  });
  if (!session) throw new NotFoundError("Sesión de caja no encontrada.");
  session.movements = [...(session.movements ?? [])].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  return toPublicCashSession(session, true);
}

export type { CashClosingType };
