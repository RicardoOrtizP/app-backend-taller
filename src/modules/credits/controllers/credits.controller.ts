import type { Request, Response } from "express";
import type { ListCreditsQueryDto } from "../dtos/list-credits-query.dto.js";
import {
  getCreditById,
  getCreditsCorte,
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

// listCreditsByCustomerController = listar créditos agrupados por cliente:
// cada grupo trae todos sus créditos y sus totales reales (pagina clientes).
export const listCreditsByCustomerController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as ListCreditsQueryDto;
  res.json(await listCreditsByCustomer(query));
};

// getCreditsCorteController = obtener corte de créditos: resumen
// por cobrar y saldo por cliente, vencidos primero.
export const getCreditsCorteController = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  res.json(await getCreditsCorte());
};

export const getCreditByIdController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(await getCreditById(String(req.params.id)));
};

export const payCreditController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(
    await payCredit(
      String(req.params.id),
      req.body as CreateCreditPaymentDto,
      getAuthUser(res).id,
    ),
  );
};
