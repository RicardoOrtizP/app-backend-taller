import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { verifyAccessToken } from "../modules/auth/services/token.service.js";
import type { StockNotification } from "../modules/notifications/notifications.service.js";
/** Sala a la que se unen los administradores conectados. */
export const ADMINS_ROOM = "admins";

/** Evento que se emite cuando un pedido se entrega. */
export const ORDER_DELIVERED_EVENT = "order:delivered";

/** Evento que se emite cuando nacen notificaciones persistentes nuevas. */
export const NOTIFICATION_CREATED_EVENT = "notification:created";

/** Payload de `notification:created`: solo las notificaciones recién creadas. */
export interface NotificationCreatedPayload {
  notifications: StockNotification[];
}

/** Payload de `order:delivered`: lo mínimo para el aviso en el panel. */
export interface OrderDeliveredPayload {
  orderId: string;
  folio: string;
  customerName: string;
  totalCents: number;
  /** Fecha de entrega en ISO (la que guardó `deliveredAt`). */
  deliveredAt: string;
  /** Quien marcó la entrega; null si no se conoce. */
  deliveredByUserId: string | null;
}

// initRealtime = iniciar tiempo real: crea el servidor Socket.IO sobre el servidor HTTP y lo protege con el JWT de acceso.
let io: SocketIOServer | null = null;

// socketsByUserId = sockets por usuario: mapa userId -> ids de socket, para excluir a quien entrega del aviso.
const socketsByUserId = new Map<string, Set<string>>();

/** Saca el token de un header `Authorization: Bearer <token>` (Postman). */
// tokenFromAuthorizationHeader = token desde header de autorización: lee el Bearer del header del handshake.
function tokenFromAuthorizationHeader(
  header: string | string[] | undefined,
): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value?.startsWith("Bearer ")) return undefined;
  const token = value.slice("Bearer ".length).trim();
  return token === "" ? undefined : token;
}

/** Resuelve el token de acceso del handshake: payload `auth` primero, header después. */
// resolveHandshakeToken = resolver token del handshake: primero el payload auth de Socket.IO, luego el header Authorization.
// OJO: el parámetro se tipa con el `Socket` propio de socket.io, NO con un
// tipo estructural escrito a mano. Con `exactOptionalPropertyTypes: true`
// en el tsconfig, un tipo como `{ headers: { authorization?: string } }`
// rechaza el `string | undefined` real de `handshake.headers` y el build
// falla con "Type 'string | undefined' is not assignable...". Usando el
// tipo oficial no hay nada que comparar: es el mismo tipo que recibe.
function resolveHandshakeToken(socket: Socket): string | undefined {
  const fromAuth = socket.handshake.auth?.token;
  if (typeof fromAuth === "string" && fromAuth.trim() !== "") return fromAuth;
  return tokenFromAuthorizationHeader(socket.handshake.headers.authorization);
}

export function initRealtime(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL ?? "http://localhost:5173",
      credentials: true,
    },
  });

  // 1º autenticar: mismo JWT de acceso que la API REST, desde `auth.token`
  // o desde el header `Authorization` (ver comentario del módulo).
  io.use((socket, next) => {
    const token = resolveHandshakeToken(socket);
    if (!token) {
      next(new Error("Token de acceso requerido."));
      return;
    }
    try {
      const payload = verifyAccessToken(token);
      // Se guarda en `socket.data`: lo usa la conexión para unirse a `admins`
      // y para saber a quién excluir de la notificación.
      socket.data.user = {
        id: payload.sub,
        email: payload.email,
        role: payload.role,
      };
      next();
    } catch {
      next(new Error("Token de acceso inválido."));
    }
  });

  io.on("connection", (socket) => {
    const userId = socket.data.user?.id as string | undefined;
    const role = socket.data.user?.role as string | undefined;

    // 2º registrar el socket por usuario (para excluirlo luego si entrega).
    if (userId) {
      const owned = socketsByUserId.get(userId) ?? new Set<string>();
      owned.add(socket.id);
      socketsByUserId.set(userId, owned);
    }

    // 3º solo los ADMIN entran a la sala que recibe los avisos.
    if (role === "ADMIN") {
      void socket.join(ADMINS_ROOM);
    }

    socket.on("disconnect", () => {
      if (!userId) return;
      const owned = socketsByUserId.get(userId);
      if (!owned) return;
      owned.delete(socket.id);
      if (owned.size === 0) socketsByUserId.delete(userId);
    });
  });

  return io;
}

// notifyOrderDelivered = avisar pedido entregado: emite `order:delivered` a la sala `admins`, sin los sockets de quien entregó.
export function notifyOrderDelivered(
  payload: OrderDeliveredPayload,
  deliveredByUserId?: string | null,
): void {
  // Sin servidor iniciado no hay a quién avisar: no es un error.
  if (!io) return;
  try {
    const excluded = deliveredByUserId
      ? [...(socketsByUserId.get(deliveredByUserId) ?? new Set<string>())]
      : [];
    // `.except()` deja fuera justo los sockets de quien marcó la entrega.
    io.to(ADMINS_ROOM).except(excluded).emit(ORDER_DELIVERED_EVENT, payload);
  } catch {
    // Una notificación nunca debe romper el cambio de estado.
  }
}

/**
 * Avisa a los administradores conectados que nacieron
 * notificaciones persistentes nuevas (faltantes de stock). Solo
 * van las RECIÉN creadas: las que ya existían el panel ya las tiene
 * por `GET /api/notifications`. A diferencia de la entrega, aquí
 * NO se excluye a quien creó o editó el pedido: el faltante le
 * importa también a quien lo capturó.
 */
// notifyStockShortage = avisar faltante de stock: emite `notification:created` a la sala `admins`, sin excluir a nadie.
export function notifyStockShortage(notifications: StockNotification[]): void {
  // Sin servidor iniciado o sin notificaciones nuevas no hay nada que avisar.
  if (!io || notifications.length === 0) return;
  try {
    const payload: NotificationCreatedPayload = { notifications };
    io.to(ADMINS_ROOM).emit(NOTIFICATION_CREATED_EVENT, payload);
  } catch {
    // Una notificación nunca debe romper la creación del pedido.
  }
}
