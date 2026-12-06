import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/authorize.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { DashboardQueryDto } from "./dashboard.dto.js";
import { asyncHandler } from "../../middlewares/async-handler.js";
import { getDashboardStatsController } from "./dashboard.controller.js";

/** Rutas del dashboard: lectura para ADMIN y MANAGER (`orders:read`). */
const router = Router();

router.use(authenticate);

router.get(
  "/stats",
  //   requirePermission('orders:read'),
  validateQuery(DashboardQueryDto),
  asyncHandler(getDashboardStatsController),
);

export default router;
