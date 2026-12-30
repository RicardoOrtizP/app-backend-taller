import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import cors from "cors";
import { notFound } from "./middlewares/not-found.js";
import { errorHandler } from "./middlewares/error-handler.js";
import authRouter from "./modules/auth/routes/auth.routes.js";
import usersRouter from "./modules/users/routes/user.routes.js";
import customersRouter from "./modules/customers/routes/customer.routes.js";
import ordersRouter from "./modules/orders/routes/order.routes.js";
import inventoryRouter from "./modules/inventory/routes/inventory.routes.js";
import cashRouter from "./modules/cash/routes/cash.routes.js";
import creditsRouter from "./modules/credits/routes/credits.router.js";
import dashboardRouter from "./modules/dashboard/dashboard.routes.js";
import notificationsRouter from "./modules/notifications/notifications.router.js";
import bankAccountsRouter from "./modules/bank-accounts/bank-accounts.routes.js";

// export function createApp() {
export const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin: [String(process.env.FRONTEND_URL), "http://localhost:5174"],
    credentials: true,
  }),
);
app.use(express.json());
app.use(cookieParser());

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRouter);
app.use("/api/users", usersRouter);
app.use("/api/customers", customersRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/cash", cashRouter);
app.use("/api/credits", creditsRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/bank-accounts", bankAccountsRouter);
// app.use('/api/supplies', suppliesRouter);

app.use(notFound);
app.use(errorHandler);

//   return app;
// }
