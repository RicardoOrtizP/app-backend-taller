import type { Request, Response } from "express";
import {
  adjustStock,
  createProduct,
  getProductById,
  listProducts,
  listStockAlerts,
  listStockMovements,
  resolveStockAlert,
  restockProduct,
  updateAlertConfig,
  updateProduct,
} from "../services/inventory.service.js";
import type { CreateProductDto } from "../dtos/create-product.dto.js";
import type { ListProductsQueryDto } from "../dtos/list-products-query.dto.js";
import type { IdParamDto } from "../../../common/dtos/id-param.dto.js";
import type { UpdateProductDto } from "../dtos/update-product.dto.js";
import type { AlertConfigDto } from "../dtos/alert-config.dto.js";
import { getAuthUser } from "../../../middlewares/authenticate.js";
import type { RestockDto } from "../dtos/restock.dto.js";
import type { AdjustStockDto } from "../dtos/adjust-stock.dto.js";
import type { ListAlertsQueryDto } from "../dtos/list-alerts-query.dto.js";

/**
 * Controladores de inventario: leen el DTO ya validado y delegan
 * en el servicio. El usuario autenticado sale de `res.locals.user`,
 * nunca del body.
 */
export const createProductController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.status(201).json(await createProduct(req.body as CreateProductDto));
};

export const listProductsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as ListProductsQueryDto;
  res.json(await listProducts(query));
};

export const getProductByIdController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(await getProductById(String(req.params.id)));
};

export const updateProductController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(
    await updateProduct(String(req.params.id), req.body as UpdateProductDto),
  );
};

export const updateAlertConfigController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(
    await updateAlertConfig(String(req.params.id), req.body as AlertConfigDto),
  );
};

export const restockProductController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(
    await restockProduct(
      String(req.params.id),
      req.body as RestockDto,
      getAuthUser(res).id,
    ),
  );
};

export const adjustStockController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(
    await adjustStock(
      String(req.params.id),
      req.body as AdjustStockDto,
      getAuthUser(res).id,
    ),
  );
};

export const listStockMovementsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as { page: number; limit: number };
  res.json(await listStockMovements(String(req.params.id), query));
};

export const listStockAlertsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const query = req.query as unknown as ListAlertsQueryDto;
  res.json(await listStockAlerts(query));
};

export const resolveStockAlertController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(await resolveStockAlert(String(req.params.id)));
};
