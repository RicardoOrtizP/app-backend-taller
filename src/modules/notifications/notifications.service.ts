import type { EntityManager } from "typeorm";
import { AppDataSource } from "../../config/data-source.js";
import { NotFoundError } from "../../errors/http-errors.js";
import {
  NotificationEntity,
  type NotificationType,
} from "./entities/notification.entity.js";
/**
 * Notificaciones persistentes del panel (hoy: faltantes de stock).
 *
 * La regla de fondo: el listado de NO leídas siempre refleja la
 * verdad ACTUAL de cada pedido. Cuando un pedido se crea o se
 * edita, `syncShortageNotifications` compara sus faltantes de hoy
 * contra las notificaciones que ya tiene y deja la lista correcta:
 * lo que ya no falta se resuelve solo, lo que falta y no se había
 * avisado se avisa, y lo que ya se marcó visto no se vuelve a
 * avisar salvo que el faltante CREZCA.
 */

/**
 * Un faltante de stock ya agregado por producto + variante: lo que
 * `validateOrderProducts` (orders) calcula y lo que la respuesta de
 * crear/editar pedido devuelve en `stockShortages`.
 */
export interface StockShortage {
  productId: string;
  variantId: string | null;
  productName: string;
  variantLabel: string | null;
  missingQuantity: number;
}

/** Notificación tal como la ve el panel (contrato de `GET /api/notifications`). */
export interface StockNotification {
  id: string;
  type: NotificationType;
  orderId: string | null;
  folio: string | null;
  productId: string | null;
  variantId: string | null;
  productName: string | null;
  variantLabel: string | null;
  missingQuantity: number | null;
  message: string;
  isRead: boolean;
  readAt: Date | null;
  readByUserId: string | null;
  createdAt: Date;
}

// toPublicNotification = convertir notificación a pública: arma la forma que ve el panel, sin campos internos de la fila.
export function toPublicNotification(
  notification: NotificationEntity,
): StockNotification {
  return {
    id: notification.id,
    type: notification.type,
    orderId: notification.orderId,
    folio: notification.folio,
    productId: notification.productId,
    variantId: notification.variantId,
    productName: notification.productName,
    variantLabel: notification.variantLabel,
    missingQuantity: notification.missingQuantity,
    message: notification.message,
    isRead: notification.isRead,
    readAt: notification.readAt,
    readByUserId: notification.readByUserId,
    createdAt: notification.createdAt,
  };
}

// buildShortageMessage = armar mensaje de faltante: el texto en español que lee el panel, con la variante entre paréntesis si la hay.
function buildShortageMessage(folio: string, shortage: StockShortage): string {
  const variantPart = shortage.variantLabel
    ? ` (${shortage.variantLabel})`
    : "";
  return `Faltan ${shortage.missingQuantity} ${shortage.productName}${variantPart} para el pedido ${folio}`;
}

// sameProductVariant = mismo producto y variante: compara la clave del faltante (producto + variante, null incluido).
function sameProductVariant(
  notification: NotificationEntity,
  shortage: StockShortage,
): boolean {
  return (
    notification.productId === shortage.productId &&
    (notification.variantId ?? null) === (shortage.variantId ?? null)
  );
}

/**
 * Sincroniza las notificaciones de faltante de UN pedido con sus
 * faltantes actuales y devuelve solo las RECIÉN creadas (para
 * emitirlas por socket después de la transacción).
 *
 * Semántica exacta:
 * 1. Se cargan todas las notificaciones STOCK_SHORTAGE del pedido,
 *    leídas y no leídas.
 * 2. Cada NO leída que no coincida EXACTAMENTE (producto, variante
 *    y cantidad faltante) con un faltante actual se marca leída
 *    automática (`readByUserId = null`): ese aviso ya no es verdad
 *    (el faltante bajó, subió o desapareció).
 * 3. Cada faltante actual: si ya hay una NO leída idéntica, se
 *    conserva tal cual (no se duplica). Si hay una LEÍDA del mismo
 *    producto + variante con cantidad faltante mayor o igual, NO
 *    se crea: ya se atendió un faltante igual o peor. En otro caso
 *    se crea una nueva no leída.
 *
 * Ojo con el paso 3: la comparación contra leídas usa solo las que
 * YA estaban leídas antes de sincronizar, no las que el paso 2
 * acaba de resolver. Si el faltante baja de 5 a 3 sin que nadie lo
 * haya visto, el aviso viejo (5) se resuelve y nace uno nuevo (3):
 * el taller todavía no sabe que faltan 3. Si en cambio el de 5 ya
 * se había marcado visto, el de 3 no se avisa (ya se atendió).
 *
 * Debe llamarse con el `manager` de la transacción que crea o
 * edita el pedido: pedido, artículos, stock y notificaciones
 * quedan guardados juntos o no queda nada.
 */
// syncShortageNotifications = sincronizar notificaciones de faltante: deja los avisos del pedido reflejando sus faltantes actuales y devuelve los recién creados.
export async function syncShortageNotifications(
  manager: EntityManager,
  order: { id: string; folio: string },
  shortages: StockShortage[],
): Promise<StockNotification[]> {
  const repo = manager.getRepository(NotificationEntity);
  // Paso 1: todas las del pedido (leídas y no leídas).
  const existing = await repo.find({
    where: { orderId: order.id, type: "STOCK_SHORTAGE" },
  });
  // Las que ya estaban leídas ANTES de sincronizar: son las que
  // cuentan como «ya atendido» en el paso 3 (ver comentario arriba).
  const alreadyRead = existing.filter((notification) => notification.isRead);
  const now = new Date();

  // Paso 2: resolver las no leídas que ya no coinciden exactamente
  // con ningún faltante actual (resolución automática, sin usuario).
  const stale = existing.filter(
    (notification) =>
      !notification.isRead &&
      !shortages.some(
        (shortage) =>
          sameProductVariant(notification, shortage) &&
          notification.missingQuantity === shortage.missingQuantity,
      ),
  );
  for (const notification of stale) {
    notification.isRead = true;
    notification.readAt = now;
    notification.readByUserId = null;
  }
  if (stale.length > 0) await repo.save(stale);

  // Paso 3: crear las que falten, sin duplicar ni re-avisar lo visto.
  const created: NotificationEntity[] = [];
  for (const shortage of shortages) {
    const alreadyAnnounced = existing.some(
      (notification) =>
        !notification.isRead &&
        sameProductVariant(notification, shortage) &&
        notification.missingQuantity === shortage.missingQuantity,
    );
    if (alreadyAnnounced) continue;
    const alreadyAttended = alreadyRead.some(
      (notification) =>
        sameProductVariant(notification, shortage) &&
        notification.missingQuantity >= shortage.missingQuantity,
    );
    if (alreadyAttended) continue;
    created.push(
      repo.create({
        type: "STOCK_SHORTAGE",
        orderId: order.id,
        folio: order.folio,
        productId: shortage.productId,
        variantId: shortage.variantId,
        productName: shortage.productName,
        variantLabel: shortage.variantLabel,
        missingQuantity: shortage.missingQuantity,
        message: buildShortageMessage(order.folio, shortage),
        isRead: false,
        readAt: null,
        readByUserId: null,
      }),
    );
  }
  if (created.length === 0) return [];
  const saved = await repo.save(created);
  return saved.map(toPublicNotification);
}

/**
 * Resuelve (marca leídas automáticas) las notificaciones no leídas
 * de un pedido. Se usa al CANCELAR: el pedido ya no necesita las
 * piezas, así que sus avisos de faltante dejan de ser verdad.
 */
// resolveOrderNotifications = resolver notificaciones del pedido: marca leídas automáticas las no leídas de un pedido (al cancelarlo).
export async function resolveOrderNotifications(
  manager: EntityManager,
  orderId: string,
): Promise<void> {
  const repo = manager.getRepository(NotificationEntity);
  const unread = await repo.find({
    where: { orderId, type: "STOCK_SHORTAGE", isRead: false },
  });
  if (unread.length === 0) return;
  const now = new Date();
  for (const notification of unread) {
    notification.isRead = true;
    notification.readAt = now;
    notification.readByUserId = null;
  }
  await repo.save(unread);
}

/**
 * Listado del panel: solo NO leídas, más recientes primero, tope
 * 50. Es la lista del taller, no de cada usuario: lo que uno marca
 * visto desaparece para todos.
 */
// listUnreadNotifications = listar notificaciones no leídas: las pendientes del panel, más recientes primero, máximo 50.
export async function listUnreadNotifications(): Promise<StockNotification[]> {
  const notifications = await AppDataSource.getRepository(
    NotificationEntity,
  ).find({
    where: { isRead: false },
    order: { createdAt: "DESC" },
    take: 50,
  });
  return notifications.map(toPublicNotification);
}

/**
 * «Marcar como vista»: la notificación sale del listado para
 * todos. Si ya estaba leída, se devuelve tal cual (idempotente:
 * conserva quién y cuándo la marcó primero). 404 si no existe.
 */
// markNotificationAsRead = marcar notificación como vista: la quita del listado registrando quién la vio; 404 si no existe.
export async function markNotificationAsRead(
  id: string,
  userId: string,
): Promise<StockNotification> {
  const repo = AppDataSource.getRepository(NotificationEntity);
  const notification = await repo.findOneBy({ id });
  if (!notification) throw new NotFoundError("Notificación no encontrada.");
  if (!notification.isRead) {
    notification.isRead = true;
    notification.readAt = new Date();
    notification.readByUserId = userId;
    await repo.save(notification);
  }
  return toPublicNotification(notification);
}

/**
 * «Marcar todas como vistas»: resuelve de una vez todo lo no
 * leído y devuelve cuántas se marcaron.
 */
// markAllNotificationsAsRead = marcar todas como vistas: resuelve todo lo no leído y devuelve cuántas fueron.
export async function markAllNotificationsAsRead(
  userId: string,
): Promise<number> {
  const repo = AppDataSource.getRepository(NotificationEntity);
  const unread = await repo.find({ where: { isRead: false } });
  if (unread.length === 0) return 0;
  const now = new Date();
  for (const notification of unread) {
    notification.isRead = true;
    notification.readAt = now;
    notification.readByUserId = userId;
  }
  await repo.save(unread);
  return unread.length;
}
