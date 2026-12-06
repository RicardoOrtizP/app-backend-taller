import { Router } from "express";
import { authenticate } from "../../../middlewares/authenticate.js";
import { requirePermission } from "../../../middlewares/authorize.js";
import { ListAlertsQueryDto } from "../dtos/list-alerts-query.dto.js";
import { validateQuery } from "../../../middlewares/validate-query.js";
import { asyncHandler } from "../../../middlewares/async-handler.js";
import {
  adjustStockController,
  createProductController,
  getProductByIdController,
  listProductsController,
  listStockAlertsController,
  listStockMovementsController,
  resolveStockAlertController,
  restockProductController,
  updateAlertConfigController,
  updateProductController,
} from "../controller/inventory.controller.js";
import { validateParams } from "../../../middlewares/validate-params.js";
import { IdParamDto } from "../../../common/dtos/id-param.dto.js";
import { ListProductsQueryDto } from "../dtos/list-products-query.dto.js";
import { CreateProductDto } from "../dtos/create-product.dto.js";
import { validateDto } from "../../../middlewares/validate-dto.js";
import { UpdateProductDto } from "../dtos/update-product.dto.js";
import { AlertConfigDto } from "../dtos/alert-config.dto.js";
import { RestockDto } from "../dtos/restock.dto.js";
import { AdjustStockDto } from "../dtos/adjust-stock.dto.js";
import { PaginationQueryDto } from "../../../common/dtos/pagination.dto.js";

/**
 * Rutas de inventario. Orden fijo: `authenticate`,
 * `requirePermission`, validación y controlador. Solo ADMIN y
 * MANAGER (`inventory:*`): un USER recibe 403.
 * Las rutas literales (`/alerts`) van antes de `/:id`.
 */
const router = Router();

router.use(authenticate);

router.get(
  "/alerts",
  //   requirePermission('inventory:read'),
  validateQuery(ListAlertsQueryDto),
  asyncHandler(listStockAlertsController),
);
router.post(
  "/alerts/:id/resolve",
  //   requirePermission('inventory:update'),
  validateParams(IdParamDto),
  asyncHandler(resolveStockAlertController),
);
router.get(
  "/products",
  //   requirePermission('inventory:read'),
  validateQuery(ListProductsQueryDto),
  asyncHandler(listProductsController),
);
router.post(
  "/products",
  //   requirePermission('inventory:create'),
  validateDto(CreateProductDto),
  asyncHandler(createProductController),
);
router.get(
  "/products/:id",
  //   requirePermission('inventory:read'),
  validateParams(IdParamDto),
  asyncHandler(getProductByIdController),
);
router.patch(
  "/products/:id",
  //   requirePermission('inventory:update'),
  validateParams(IdParamDto),
  validateDto(UpdateProductDto),
  asyncHandler(updateProductController),
);
router.patch(
  "/products/:id/alert-config",
  //   requirePermission('inventory:update'),
  validateParams(IdParamDto),
  validateDto(AlertConfigDto),
  asyncHandler(updateAlertConfigController),
);
router.post(
  "/products/:id/restock",
  //   requirePermission('inventory:update'),
  validateParams(IdParamDto),
  validateDto(RestockDto),
  asyncHandler(restockProductController),
);
router.post(
  "/products/:id/adjust",
  //   requirePermission('inventory:update'),
  validateParams(IdParamDto),
  validateDto(AdjustStockDto),
  asyncHandler(adjustStockController),
);
router.get(
  "/products/:id/movements",
  //   requirePermission('inventory:read'),
  validateParams(IdParamDto),
  validateQuery(PaginationQueryDto),
  asyncHandler(listStockMovementsController),
);

export default router;
