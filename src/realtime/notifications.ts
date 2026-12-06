import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { verifyAccessToken } from "../modules/auth/services/token.service.js";
/**
 * Notificaciones en tiempo real (Socket.IO)
 *
 * Solo hay un evento por ahora 'order.delivered', que avisa a los administradores conectados, cuando un pedido pasa a ENTREGADO.
 * El socket se autentica con el MISMO access token JWT de la API
 * (va en socket.handshake.auth.token) sin token válido no hay conexion. Solo los sockets con rol ADMIN entran a la sala admins
 * y la notificacion excluye a quien marcó la entrega (ese usuario ya lo ve en su panel)
 *
 * Si el servidor de Scoket.IO no está iniciado (tests, scripts), las funciones de emision
 * no hacen nada: notificar nunca debe romper
 * el cambio de estado del pedido
 */

// Sala a la que se une los administradores conectados
export const ADMINS_ROOM = "admins";
// Evento que se emite cuando un pedido se entrega
export const ORDER_DELIVERED_EVENT = "order:delivered";

// Payload de order:delyvered lo minimo para el aviso en el panel
export interface OrderDeliveredPayload {
  orderId: string;
  folio: string;
  customerName: string;
  totalCents: number;
  // Fecha de entrega en ISO (la que guardo deliveredAt)
  deliveredAt: string;
  // Quien marco la entrefa; null si no se conoce
  deliveredByUserId: string | null;
}

// initRealtime = iniciar tiempo real: crea el servidor Socket.IO sobre el servidor HTTP y lo protege con el JWT
let io: SocketIOServer | null = null;
// socketsByUserId = sockers por usuario mapa userId -> ids de socket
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
function resolveHandshakeToken(socket: Socket): string | undefined {
  const fromAuth = socket.handshake.auth?.token;
  if (typeof fromAuth === "string" && fromAuth.trim() !== "") return fromAuth;
  return tokenFromAuthorizationHeader(socket.handshake.headers.authorization);
}

export function initRealtime(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    transports: ["websocket"],
    cors: {
      origin: "*", //process.env.FRONTEND_URL ?? "http://localhost:5173",
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  // 1 autenticar: mismo JWT de acceso que las API REST. desde auth.token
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

  io.engine.on("connection_error", (err) => {
    console.log("Motivo del rechazo:", err.code, err.message, err.context);
  });

  io.on("connection", (socket) => {
    const userId = socket.data.user?.id as string | undefined;
    const role = socket.data.user?.role as string | undefined;
    console.log("usuario conectado", socket.data.user);
    // 2- registrar el socket por usuario (para excluirlo luego si entrega)
    if (userId) {
      const owned = socketsByUserId.get(userId) ?? new Set<string>();
      owned.add(socket.id);
      socketsByUserId.set(userId, owned);
    }

    // 3. solo los ADMIN entran a la sala que recibe los avisos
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

// notyfyOrderDelivered = avisar pedido entregado
export function notifyOrderDelivered(
  payload: OrderDeliveredPayload,
  deliveredByUserId?: string | null,
): void {
  // sin servidor iniciado no hay a quien avisar no es un error
  if (!io) return;

  try {
    const excluded = deliveredByUserId
      ? [...(socketsByUserId.get(deliveredByUserId) ?? new Set<string>())]
      : [];
    // .except() deja fuera justo los sockets de quien marcó la entrega
    io.to(ADMINS_ROOM).except(excluded).emit(ORDER_DELIVERED_EVENT, payload);
  } catch {}
}
