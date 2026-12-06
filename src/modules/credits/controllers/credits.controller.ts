import type { Request, Response } from "express";
import type { ListCreditsQueryDto } from "../dtos/list-credits-query.dto.js";
import {
  getCreditById,
  listCreditInstallments,
  listCredits,
  listCreditsByCustomer,
  payCredit,
} from "../services/credit.service.js";
import type { IdParamDto } from "../../../common/dtos/id-param.dto.js";
import type { CreateCreditPaymentDto } from "../dtos/create-credit-payment.dto.js";
import { getAuthUser } from "../../../middlewares/authenticate.js";

/**
 * Controladores de créditos: leen el DTO ya validado y delegan en
 * el servicio. El usuario autenticado sale de `res.locals.user`.
 */
export const listCreditsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as ListCreditsQueryDto;
  res.json(await listCredits(query));
};

export const getCreditByIdController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  res.json(await getCreditById(params.id));
};

export const listCreditInstallmentsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  res.json(await listCreditInstallments(params.id));
};

export const payCreditController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  const dto = req.body as CreateCreditPaymentDto;
  res.json(await payCredit(params.id, dto, getAuthUser(res).id));
};

// listCreditsByCustomerController = listar créditos agrupados por cliente:
// cada grupo trae todos sus créditos y sus totales reales (pagina clientes).
export const listCreditsByCustomerController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as ListCreditsQueryDto;
  res.json(await listCreditsByCustomer(query));
};
