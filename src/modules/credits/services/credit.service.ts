import type { EntityManager, SelectQueryBuilder } from "typeorm";
import { AppDataSource } from "../../../config/data-source.js";
import {
  BadRequestError,
  NotFoundError,
  ValidationError,
} from "../../../errors/http-errors.js";
import { CreditInstallmentEntity } from "../entities/credit-installment.entity.js";
import { CreditPaymentEntity } from "../entities/credit-payment.entity.js";
import { CreditEntity } from "../entities/credit.entity.js";
import { OrderEntity } from "../../orders/entities/order.entity.js";
import { splitIntoInstallments } from "../../orders/services/orders.pricing.js";
import { pageSkip, toPage, type Page } from "../../../common/pagination.js";
import { recordCashIncomeIfOpen } from "../../cash/services/cash.service.js";
import type { CreateCreditPaymentDto } from "../dtos/create-credit-payment.dto.js";
import type { ListCreditsQueryDto } from "../dtos/list-credits-query.dto.js";

export interface PublicCreditInstallment {
  id: string;
  number: number;
  dueDate: Date;
  amountCents: number;
  paidCents: number;
  status: string;
}

export interface PublicCreditPayment {
  id: string;
  amountCents: number;
  method: string;
  paidAt: Date;
  // note: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface PublicCredit {
  id: string;
  orderId: string;
  orderFolio: string | null;
  customerId: string;
  customerName: string | null;
  customerPhone: string | null;
  totalCents: number;
  paidCents: number;
  pendingCents: number;
  status: string;
  weeks: number;
  weeklyAmountCents: number;
  nextDueDate: Date | null;
  installments?: PublicCreditInstallment[];
  payments?: PublicCreditPayment[];
  createdAt: Date;
  updatedAt: Date;
}

/** Resumen por cliente: lo que muestra la tabla de créditos. */
export interface PublicCreditByCustomer {
  customerId: string;
  customerName: string | null;
  customerPhone: string | null;
  totalCreditCents: number;
  paidCents: number;
  pendingCents: number;
  credits: PublicCredit[];
}

function toPublicInstallment(
  i: CreditInstallmentEntity,
): PublicCreditInstallment {
  const overdue =
    i.status === "PENDIENTE" &&
    i.dueDate &&
    new Date(i.dueDate).getTime() < Date.now();
  return {
    id: i.id,
    number: i.number,
    dueDate: i.dueDate,
    amountCents: i.amountCents,
    paidCents: i.paidCents,
    status: overdue ? "VENCIDA" : i.status,
  };
}

function toPublicPayment(p: CreditPaymentEntity): PublicCreditPayment {
  return {
    id: p.id,
    amountCents: p.amountCents,
    method: p.method,
    paidAt: p.paidAt,
    createdByUserId: p.createdByUserId,
    createdAt: p.createdAt,
  };
}

// toPublivCredit - convertir crédito a público, arma la forma que ve el panel de un credito, con parcialidades y pagos si se piden.
export function toPublicCredit(
  credit: CreditEntity,
  opts: { installments?: boolean; payments?: boolean } = {},
): PublicCredit {
  const installments = [...(credit.installments ?? [])].sort(
    (a, b) => a.number - b.number,
  );
  const nextPending = installments.find((i) => i.status === "PENDIENTE");

  return {
    id: credit.id,
    orderId: credit.orderId,
    orderFolio: credit.order?.folio ?? null,
    customerId: credit.customerId,
    customerName: credit.customer?.name ?? null,
    customerPhone: credit.customer?.phone ?? null,
    totalCents: credit.totalCents,
    paidCents: credit.paidCents,
    pendingCents: credit.pendingCents,
    status: credit.status,
    weeks: credit.weeks,
    weeklyAmountCents: credit.weeklyAmountCents,
    nextDueDate: credit.nextDueDate ?? nextPending?.dueDate ?? null,
    ...(opts.installments
      ? { installments: installments.map(toPublicInstallment) }
      : {}),
    ...(opts.payments
      ? {
          payments: [...(credit.payments ?? [])]
            .sort(
              (a, b) =>
                new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime(),
            )
            .map(toPublicPayment),
        }
      : {}),
    createdAt: credit.createdAt,
    updatedAt: credit.updatedAt,
  };
}

function credits() {
  return AppDataSource.getRepository(CreditEntity);
}

async function getCreditOr404(id: string): Promise<CreditEntity> {
  const credit = await credits().findOne({
    where: { id },
    relations: {
      order: true,
      customer: true,
      installments: true,
      payments: true,
    },
  });
  if (!credit) throw new NotFoundError("Crédito no encontrado.");
  return credit;
}

/**
 * Crea el crédito de un pedido a credito, cosn sus parcialidades semanales, en la transaccion del pedido (`manager`).
 * 'totalCents' = total del pedido - anticipo. Si es 0 (todo anticipado), igual se crea en SALDADO sin parcialidades.
 */
// createCreditForOrder = crear crédito del pedido: crea el crédito y sus parcialidades semanales en la misma transaccion del pedido.
export async function createCreditForOrder(
  manager: EntityManager,
  order: OrderEntity,
  weeks = 4,
): Promise<CreditEntity> {
  const totalCents = Math.max(0, order.totalCents - order.depositCents);
  const creditRepo = manager.getRepository(CreditEntity);
  const installmentRepo = manager.getRepository(CreditInstallmentEntity);
  const amounts = splitIntoInstallments(totalCents, weeks);
  const firstDue = nextSaturday(order.createdAt);
  const credit = await creditRepo.save(
    creditRepo.create({
      orderId: order.id,
      customerId: order.customerId,
      totalCents,
      paidCents: 0,
      pendingCents: totalCents,
      status: totalCents === 0 ? "SALDADO" : "PENDIENTE",
      weeks,
      weeklyAmountCents: amounts[0] ?? 0,
      nextDueDate: totalCents === 0 ? null : firstDue,
      // totalCents === 0
      //   ? null
      //   : new Date(order.createdAt.getTime() + 7 * 24 * 60 * 60 * 1000),
    }),
  );
  if (totalCents > 0) {
    const base = order.createdAt.getTime();
    await installmentRepo.save(
      amounts.map((amountCents, index) =>
        installmentRepo.create({
          creditId: credit.id,
          number: index + 1,
          dueDate: new Date(
            firstDue.getTime() + index * 7 * 24 * 60 * 60 * 1000,
          ) /*new Date(base + (index + 1) * 7 * 24 * 60 * 60 * 1000),*/,
          amountCents,
          paidCents: 0,
          status: "PENDIENTE",
        }),
      ),
    );
  }
  return credit;
}

export async function listCredits(
  query: ListCreditsQueryDto,
): Promise<Page<PublicCreditByCustomer>> {
  const { page, limit, status, search } = query;
  const qb = credits()
    .createQueryBuilder("credit")
    .leftJoinAndSelect("credit.order", "order")
    .leftJoinAndSelect("credit.customer", "customer");

  if (status) qb.andWhere("credit.status = :status", { status });
  if (search) {
    const term = `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`;
    qb.andWhere(
      "(customer.name ILIKE :term OR customer.phone ILIKE :term OR order.folio ILIKE :term)",
      { term },
    );
  }

  qb.orderBy("credit.createdAt", "DESC").addOrderBy("credit.id", "ASC");
  const [all, total] = await qb
    .skip(pageSkip(page, limit))
    .take(limit)
    .getManyAndCount();

  // Agrupado por cliente: un cliente puede tener varios pedidos a credito.
  const byCustomer = new Map<string, PublicCreditByCustomer>();
  for (const credit of all) {
    const pub = toPublicCredit(credit);
    const key = credit.customerId;
    const group = byCustomer.get(key) ?? {
      customerId: key,
      customerName: credit.customer?.name ?? null,
      customerPhone: credit.customer?.phone ?? null,
      totalCreditCents: 0,
      paidCents: 0,
      pendingCents: 0,
      credits: [],
    };

    group.totalCreditCents += pub.totalCents;
    group.paidCents += pub.paidCents;
    group.pendingCents += pub.pendingCents;
    group.credits.push(pub);
    byCustomer.set(key, group);
  }
  // El total de la página es de creditos, el agrupado se hace sobre la página pedida (el panel pagina creditos, no clientes)
  return toPage([...byCustomer.values()], total, page, limit);
}

// getCreditById - obtener crédito por id, devuelve un crédito con sus parcialidades y pags, o 404
export async function getCreditById(id: string): Promise<PublicCredit> {
  return toPublicCredit(await getCreditOr404(id), {
    installments: true,
    payments: true,
  });
}

// listCreditInstallments - listar parcialidades del crédito, las semanas del plan en orden, con su estado
export async function listCreditInstallments(
  id: string,
): Promise<PublicCreditInstallment[]> {
  const credit = await getCreditOr404(id);
  return [...credit.installments]
    .sort((a, b) => a.number - a.number)
    .map(toPublicInstallment);
}

// applyPaymentToInstallments - aplicarAbonoAParcialidades - reparte el abono entre las parcialidades en ordern (la mas antigua primero)
// cada que se cubre se pasa a PAGADA. Devuelve las parcialidades actualizadas.
//applyPaymentToInstallments - aplicar abono a parcialidades - reparte el abono entre las semanas más antiguas primero
async function applyPaymentToInstallments(
  manager: EntityManager,
  installments: CreditInstallmentEntity[],
  amountCents: number,
): Promise<CreditInstallmentEntity[]> {
  // Se ordena por número de semana, el cliente siempre paga primero la semana más antigua que debe,
  let remaining = amountCents;
  const installmentRepo = manager.getRepository(CreditInstallmentEntity);
  const ordered = [...installments].sort((a, b) => a.number - b.number);
  for (const installment of ordered) {
    if (remaining <= 0) break;
    if (installment.status === "PAGADA") continue;
    const missing = installment.amountCents - installment.paidCents;
    const applied = Math.min(missing, remaining);
    installment.paidCents += applied;
    remaining -= applied;
    if (installment.paidCents >= installment.amountCents)
      installment.status = "PAGADA";
    await installmentRepo.save(installment);
  }
  return ordered;
}

// decreaseOrderBalance = bajarSaldoDelPedido, descuenta el abono del saldo
// pendiente del pedido (balanceCents), nunca baja de 0, un abono no puede dejar saldo negativo aunque el crédito ya esté saldado.
async function decreaseOrderBalance(
  manager: EntityManager,
  orderId: string,
  amountCents: number,
): Promise<void> {
  const orderRepo = manager.getRepository(OrderEntity);
  const order = await orderRepo.findOneBy({ id: orderId });
  if (!order) return;
  order.balanceCents = Math.max(0, order.balanceCents - amountCents);
  await orderRepo.save(order);
}

/**
 * Registrar un abono al crédito
 *
 * Valida amount <= pendiente (422 si excede). Actualiza paid/pending/status del crédito y aplica el abono a las parcialidades en orden
 * (la mas antigua primero). Si el método es EFECTIVO y hay caja abierta, crea el ingreso en caja automaticamente; no no hay caja abierta, el pago se registra igual y la respuesta lleva 'cashSessionMissing: true'
 * Tambien baja el balanceCents del pedido
 */
// PayCredit = pagar crédito: registra un abonon, lo reparte entre parcialidades y crea el ingreso en caja si es en efectivo.
export async function payCredit(
  id: string,
  dto: CreateCreditPaymentDto,
  userId: string,
): Promise<PublicCredit & { cashSessionMissing?: boolean }> {
  let cashSessionMissing = false;
  const updated = await AppDataSource.transaction(async (manager) => {
    const creditRepo = manager.getRepository(CreditEntity);
    const credit = await creditRepo.findOne({
      where: { id },
      relations: {
        order: true,
        customer: true,
        installments: true,
        payments: true,
      },
    });
    if (!credit) throw new NotFoundError("Crédito no encontrado.");
    if (credit.status === "SALDADO") {
      throw new BadRequestError("Este crédito ya está saldado.");
    }
    if (dto.amountCents > credit.pendingCents) {
      throw new ValidationError("Revisa los datos del formulario.", {
        amountCents: `El abono no puede ser mayor que el saldo pendiente (${credit.pendingCents} centavos).`,
      });
    }

    //1. se guarda el pago: es el comprobante del abono y enlaza con caja si aplica
    const paymentRepo = manager.getRepository(CreditPaymentEntity);
    const payment = await paymentRepo.save(
      paymentRepo.create({
        creditId: credit.id,
        amountCents: dto.amountCents,
        method: dto.method,
        paidAt: new Date(),
        createdByUserId: userId,
      }),
    );
    // 2. El abono se reparte entre las parcialidades más antiguas primero
    const installments = await applyPaymentToInstallments(
      manager,
      credit.installments,
      dto.amountCents,
    );

    // 3. Se actualizan los totales del crédito y su próxima fecha de cobro.
    // Parcial (solo el id, y los campos que cambian), guardar la entidad completa con sus relaciones cargadas haria que typeorm desvinculara los pagos que no estan en el array cargado.
    credit.paidCents += dto.amountCents;
    credit.pendingCents -= dto.amountCents;
    credit.status = credit.pendingCents === 0 ? "SALDADO" : "PARCIAL";
    const nextPending = installments.find((i) => i.status === "PENDIENTE");
    credit.nextDueDate = nextPending?.dueDate ?? null;
    await creditRepo.save({
      id: credit.id,
      paidCents: credit.paidCents,
      pendingCents: credit.pendingCents,
      status: credit.status,
      nextDueDate: credit.nextDueDate,
    });
    // 4 el saldo del pedido baja en la misma cantidad que el abono
    await decreaseOrderBalance(manager, credit.orderId, dto.amountCents);

    // 5. si es efectivo y hay caja abierta, el ingreso entra a caja solo;
    // si no hay caja, el pago queda registrado igual y se avisa con el flag.
    if (dto.method === "EFECTIVO") {
      const recorded = await recordCashIncomeIfOpen(manager, {
        concept: `Abono a crédito - pedido ${credit.order?.folio ?? credit.orderId}`,
        amountCents: dto.amountCents,
        paymentMethod: "EFECTIVO",
        orderId: credit.orderId,
        creditPaymentId: payment.id,
        createdByUserId: userId,
      });
      cashSessionMissing = !recorded;
    }
    return credit.id;
  });
  const result = await getCreditOr404(updated);
  return {
    ...toPublicCredit(result, { installments: true, payments: true }),
    ...(cashSessionMissing ? { cashSessionMissing: true } : {}),
  };
}

/**
 * Replanear el crédito cuando cambia el total del pedido
 * (al editarlo con `PATCH /api/orders/:id`).
 *
 * Reglas:
 * - Las parcialidades PAGADAS quedan intactas: ni su monto ni su
 *   fecha se tocan (ese dinero ya entró).
 * - Solo las NO pagadas se replanean para cubrir el nuevo saldo
 *   (`total - anticipo - pagado`): conservan su número y su fecha,
 *   y se reparten el saldo con `splitIntoInstallments`. Si una
 *   parcialidad estaba pagada a medias, se respeta lo ya abonado
 *   (`amountCents = paidCents + parte del saldo`).
 * - Si el saldo queda en 0, el crédito pasa a SALDADO: las no
 *   pagadas sin abono se eliminan y las pagadas a medias se cierran
 *   (`amountCents = paidCents`, PAGADA).
 * - Si NO queda ninguna parcialidad sin pagar y aún hay saldo
 *   (todo estaba pagado y el total subió), se crean parcialidades
 *   nuevas con los números siguientes, una por semana desde la
 *   última fecha.
 * - `Credit.totalCents / pendingCents / weeklyAmountCents /
 *   status / nextDueDate` se actualizan en la misma transacción
 *   del pedido (`manager`). Sin crédito para el pedido, no hace nada.
 */
// replanCreditForOrder = replanear crédito del pedido: reparte el nuevo saldo solo entre las parcialidades no pagadas, sin tocar las pagadas.
export async function replanCreditForOrder(
  manager: EntityManager,
  order: OrderEntity,
): Promise<CreditEntity | null> {
  const creditRepo = manager.getRepository(CreditEntity);
  const installmentRepo = manager.getRepository(CreditInstallmentEntity);
  const credit = await creditRepo.findOne({
    where: { orderId: order.id },
    relations: { installments: true },
  });
  if (!credit) return null;

  // Nuevo saldo a crédito: total nuevo menos anticipo, menos lo ya pagado.
  const newCreditTotal = Math.max(0, order.totalCents - order.depositCents);
  const newPending = Math.max(0, newCreditTotal - credit.paidCents);

  // Las pagadas no se tocan; las demás se ordenan por número de semana.
  const paid = (credit.installments ?? []).filter((i) => i.status === "PAGADA");
  let unpaid = [...(credit.installments ?? [])]
    .filter((i) => i.status !== "PAGADA")
    .sort((a, b) => a.number - b.number);

  if (newPending === 0) {
    // Saldo en 0: las no pagadas sin abono desaparecen; las pagadas a
    // medias se cierran por lo abonado (su monto pasa a ser lo pagado).
    for (const installment of unpaid) {
      if (installment.paidCents > 0) {
        installment.amountCents = installment.paidCents;
        installment.status = "PAGADA";
        await installmentRepo.save(installment);
      } else {
        await installmentRepo.remove(installment);
      }
    }
    unpaid = [];
  } else if (unpaid.length === 0) {
    // Todo pagado y el total subió: se crean parcialidades nuevas con
    // los números siguientes, una por semana desde la última fecha.
    const numbers = (credit.installments ?? []).map((i) => i.number);
    const lastNumber = numbers.length > 0 ? Math.max(...numbers) : 0;
    const lastDue = (credit.installments ?? [])
      .map((i) => new Date(i.dueDate).getTime())
      .reduce((max, t) => Math.max(max, t), order.createdAt.getTime());
    const firstNewDue = nextSaturday(new Date(lastDue));
    const count = Math.max(1, credit.weeks - paid.length);
    const amounts = splitIntoInstallments(newPending, count);
    unpaid = await installmentRepo.save(
      amounts.map((amountCents, index) =>
        installmentRepo.create({
          creditId: credit.id,
          number: lastNumber + index + 1,
          dueDate: new Date(
            firstNewDue.getTime() + (index + 1) * 7 * 24 * 60 * 60 * 1000,
          ),
          amountCents,
          paidCents: 0,
          status: "PENDIENTE",
        }),
      ),
    );
  } else {
    // Reparto del saldo entre las no pagadas, conservando número y
    // fecha; cada una suma su abono parcial (si lo tiene) + su parte.
    const shares = splitIntoInstallments(newPending, unpaid.length);
    for (let index = 0; index < unpaid.length; index += 1) {
      const installment = unpaid[index];
      installment!.amountCents = installment!.paidCents + shares[index]!;
      if (installment!.paidCents >= installment!.amountCents) {
        installment!.status = "PAGADA";
      }
      await installmentRepo.save(installment!);
    }
    // Las que se cerraron con el reparto ya no están pendientes.
    unpaid = unpaid.filter((i) => i.status === "PENDIENTE");
  }

  // Totales del crédito y próxima fecha de cobro, con guardado PARCIAL
  // (solo los campos que cambian, como en `payCredit`).
  const firstUnpaid = [...unpaid].sort((a, b) => a.number - b.number)[0];
  await creditRepo.save({
    id: credit.id,
    totalCents: newCreditTotal,
    pendingCents: newPending,
    weeklyAmountCents: firstUnpaid?.amountCents ?? 0,
    status:
      newPending === 0
        ? "SALDADO"
        : credit.paidCents > 0
          ? "PARCIAL"
          : "PENDIENTE",
    nextDueDate: firstUnpaid?.dueDate ?? null,
  });

  return creditRepo.findOne({
    where: { id: credit.id },
    relations: { installments: true },
  });
}

// listCreditsByCustomer = listar créditos agrupados por cliente: pagina CLIENTES (no créditos).
// A diferencia de listCredits (que pagina créditos y agrupa la página pedida, por lo que un
// cliente con más créditos que el límite se parte en varias páginas con totales parciales),
// aquí cada grupo trae TODOS los créditos del cliente y sus totales reales: un cliente con
// 25 créditos sale en una sola página con sus 25 créditos y su total completo.
// El `total` del sobre es la cantidad de CLIENTES (no de créditos).
// Los filtros (estatus y búsqueda) se aplican a los créditos antes de agrupar: un grupo solo
// suma los créditos que pasan el filtro (p. ej. con estatus SALDADO, el grupo trae solo sus
// créditos saldados; con búsqueda por folio, solo el crédito de ese folio).
export async function listCreditsByCustomer(
  query: ListCreditsQueryDto,
): Promise<Page<PublicCreditByCustomer>> {
  const { page, limit, status, search } = query;
  const term = search
    ? `%${search.trim().replace(/[%_\\]/g, "\\$&")}%`
    : undefined;

  // applyCreditFilters = aplicarFiltrosDeCreditos: estatus y búsqueda (nombre/teléfono
  // del cliente o folio del pedido) sobre el query builder que se le pase.
  const applyCreditFilters = (qb: SelectQueryBuilder<CreditEntity>): void => {
    if (status) qb.andWhere("credit.status = :status", { status });
    if (term) {
      qb.andWhere(
        "(customer.name ILIKE :term OR customer.phone ILIKE :term OR order.folio ILIKE :term)",
        { term },
      );
    }
  };

  // Consulta base com los filtros, se clona para cada paso,
  const base = credits()
    .createQueryBuilder("credit")
    .leftJoin("credit.customer", "customer")
    .leftJoin("credit.order", "order");
  applyCreditFilters(base);

  // Paso 1: los clientes de la página, ordenados por su crédito más
  // reciente (MAX(createdAt) DESC). Un cliente = una fila.
  // El alias va entrecomillado ("lastCreditAt"): sin comillas, el motor
  // lo pasa a minúsculas y ya no encuentra la columna del SELECT.
  const customerRows = await base
    .clone()
    .select("credit.customerId", "customerId")
    .addSelect("MAX(credit.createdAt)", "lastCreditAt")
    .groupBy("credit.customerId")
    .orderBy('"lastCreditAt"', "DESC")
    .offset(pageSkip(page, limit))
    .limit(limit)
    .getRawMany<{ customerId: string; lastCreditAt: Date }>();

  // Total de clientes (para el paginador): mismo filtro, sin paginar.
  const totalRows = await base
    .clone()
    .select("credit.customerId", "customerId")
    .groupBy("credit.customerId")
    .getRawMany();
  const totalCustomers = totalRows.length;

  const customerIds = customerRows.map((r) => r.customerId);
  if (customerIds.length === 0) return toPage([], totalCustomers, page, limit);

  // Paso 2: TODOS los créditos (con los filtros) de esos clientes,
  // con su pedido y su cliente para armar la forma pública.
  const qb = credits()
    .createQueryBuilder("credit")
    .leftJoinAndSelect("credit.order", "order")
    .leftJoinAndSelect("credit.customer", "customer")
    .where("credit.customerId IN (:...customerIds)", { customerIds });
  applyCreditFilters(qb);
  qb.orderBy("credit.createdAt", "DESC").addOrderBy("credit.id", "ASC");
  const all = await qb.getMany();

  // Agrupado por cliente, en el orden de la página (crédito más reciente
  // primero): cada grupo queda completo, con sus totales reales.
  const byCustomer = new Map<string, PublicCreditByCustomer>();
  for (const id of customerIds) {
    byCustomer.set(id, {
      customerId: id,
      customerName: null,
      customerPhone: null,
      totalCreditCents: 0,
      paidCents: 0,
      pendingCents: 0,
      credits: [],
    });
  }
  for (const credit of all) {
    const pub = toPublicCredit(credit);
    const group = byCustomer.get(credit.customerId);
    if (!group) continue;
    if (group.customerName === null) {
      group.customerName = credit.customer?.name ?? null;
      group.customerPhone = credit.customer?.phone ?? null;
    }
    group.totalCreditCents += pub.totalCents;
    group.paidCents += pub.paidCents;
    group.pendingCents += pub.pendingCents;
    group.credits.push(pub);
  }
  return toPage([...byCustomer.values()], totalCustomers, page, limit);
}

// nextSaturday = próximo sábado: el primer sábado DESPUÉS de la fecha dada.
// Si la fecha ya es sábado, devuelve el siguiente (7 días después): el
// cliente necesita al menos unos días antes del primer cobro, y un cobro
// el mismo día de la venta no tiene sentido. Las parcialidades se cobran
// los sábados, no cada 7 días desde la creación.
// Ojo con la zona horaria: el backend usa la hora local del servidor
// (como todo lo demás: createdAt, deliveredAt, caja); el servidor del
// taller corre en México, así que "sábado" es el sábado del taller.
export function nextSaturday(from: Date): Date {
  const day = from.getDay();
  const daysUntil = (6 - day + 7) % 7 || 7; // 1...7 días hasta el sabado siguiente
  return new Date(from.getTime() + daysUntil * 24 * 60 * 60 * 1000);
}
