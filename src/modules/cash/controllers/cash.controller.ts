import type { Request, Response } from "express";
import {
  closeCashSession,
  createCashMovement,
  getCashSessionById,
  getCurrentCashSession,
  listCashSessions,
  openCashSession,
} from "../services/cash.service.js";
import type { OpenCashDto } from "../dtos/open-cash.dto.js";
import { getAuthUser } from "../../../middlewares/authenticate.js";
import type { CreateCashMovementDto } from "../dtos/create-cash-movement.dto.js";
import type { CloseCashDto } from "../dtos/close-cash.dto.js";
import type { ListCashSessionsQueryDto } from "../dtos/list-cash-sessions-query.dto.js";
import type { IdParamDto } from "../../../common/dtos/id-param.dto.js";

/**
 * Controladores de caja: leen el DTO ya validado y delegan en el
 * servicio. El usuario autenticado sale de `res.locals.user`.
 */
export const openCashController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const dto = req.body as unknown as OpenCashDto;
  res.status(201).json(await openCashSession(dto, getAuthUser(res).id));
};

export const getCurrentCashController = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  res.json(await getCurrentCashSession());
};

export const createCashMovementController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const dto = req.body as CreateCashMovementDto;
  res.status(201).json(await createCashMovement(dto, getAuthUser(res).id));
};

export const closeCashController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const dto = req.body as CloseCashDto;
  res.json(await closeCashSession(dto, getAuthUser(res).id));
};

export const listCashSessionsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as ListCashSessionsQueryDto;
  res.json(await listCashSessions(query));
};

export const getCashSessionByIdController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  res.json(await getCashSessionById(params.id));
};
