import "reflect-metadata";
import http from "node:http";
import { AppDataSource } from "./config/data-source.js";
import { initRealtime } from "./realtime/notifications.js";
import { app } from "./app.js";

async function bootstrap() {
  // Inicializar la conexión a la base de datos
  await AppDataSource.initialize();
  // Puerto en el que corre la aplicación
  const PORT = Number(process.env.PORT ?? "3000");
  // const server = createApp().listen(PORT, () => {
  //   console.log(`App taller corriendo en http://localhost:${PORT}`);
  // });

  const httpServer = http.createServer(app);
  initRealtime(httpServer);

  httpServer.listen(PORT, () => {
    console.log(`App taller corriendo en http://localhost:${PORT}`);
  });

  async function shutdown() {
    httpServer.close(async () => {
      process.exit(0);
    });
  }

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

bootstrap().catch((error) => {
  console.error("Error al iniciar servidor.", error);
  process.exit(1);
});
