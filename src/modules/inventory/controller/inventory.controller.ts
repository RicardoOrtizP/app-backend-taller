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
 * Controladores de inventario, leer el DTO ya validado y delegan el servicio
 */
export const createProductController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const dto = req.body as CreateProductDto;
  res.status(201).json(await createProduct(dto));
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
  const params = req.params as unknown as IdParamDto;
  res.json(await getProductById(params.id));
};

export const updateProductController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  const dto = req.body as unknown as UpdateProductDto;
  res.json(await updateProduct(params.id, dto));
};

export const updateAlertConfigController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  const dto = req.body as unknown as AlertConfigDto;
  res.json(await updateAlertConfig(params.id, dto));
};

export const restockProductController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  const dto = req.body as RestockDto;
  res.json(await restockProduct(params.id, dto, getAuthUser(res).id));
};

export const adjustStockController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  const dto = req.body as AdjustStockDto;
  res.json(await adjustStock(params.id, dto, getAuthUser(res).id));
};

export const listStockMovementsController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  const query = req.query as unknown as { page: number; limit: number };
  res.json(await listStockMovements(params.id, query));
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
  const params = req.params as unknown as IdParamDto;
  res.json(await resolveStockAlert(params.id));
};
