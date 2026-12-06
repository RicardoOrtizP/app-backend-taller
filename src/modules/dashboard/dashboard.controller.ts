import type { Request, Response } from "express";
import type { DashboardQueryDto } from "./dashboard.dto.js";
import { getDashboardStats } from "./dashboard.service.js";

/** Estadísticas del dashboard: KPIs + ingresos por día + pedidos por estatus. */
export const getDashboardStatsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as DashboardQueryDto;
  res.json(await getDashboardStats(query));
};
