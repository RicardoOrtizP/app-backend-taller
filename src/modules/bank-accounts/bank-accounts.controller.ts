import type { Request, Response } from "express";
import type {
  CreateBankAccountDto,
  ListBankAccountsQueryDto,
  UpdateBankAccountDto,
} from "./bank-accounts.dto.js";
import {
  createBankAccount,
  listBankAccounts,
  updateBankAccount,
} from "./bank-accounts.service.js";

/**
 * Controladores de cuentas bancarias: leen el DTO ya validado y
 * delegan en el servicio. Payload directo, como el resto del
 * proyecto: la lista es un arreglo de cuentas (sin sobre de
 * paginación: son pocas y el panel las necesita todas para el
 * selector de cuenta destino).
 */
export const listBankAccountsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as ListBankAccountsQueryDto;
  res.json(await listBankAccounts(query));
};

export const createBankAccountController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res
    .status(201)
    .json(await createBankAccount(req.body as CreateBankAccountDto));
};

export const updateBankAccountController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(
    await updateBankAccount(
      String(req.params.id),
      req.body as UpdateBankAccountDto,
    ),
  );
};
