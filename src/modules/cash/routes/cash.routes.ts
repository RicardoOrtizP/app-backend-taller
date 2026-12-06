import { Router } from "express";
import { authenticate } from "../../../middlewares/authenticate.js";
import { requirePermission } from "../../../middlewares/authorize.js";
import { OpenCashDto } from "../dtos/open-cash.dto.js";
import { validateDto } from "../../../middlewares/validate-dto.js";
import { asyncHandler } from "../../../middlewares/async-handler.js";
import {
  closeCashController,
  createCashMovementController,
  getCashSessionByIdController,
  getCurrentCashController,
  listCashSessionsController,
  openCashController,
} from "../controllers/cash.controller.js";
import { CreateCashMovementDto } from "../dtos/create-cash-movement.dto.js";
import { CloseCashDto } from "../dtos/close-cash.dto.js";
import { ListCashSessionsQueryDto } from "../dtos/list-cash-sessions-query.dto.js";
import { validateQuery } from "../../../middlewares/validate-query.js";
import { validateParams } from "../../../middlewares/validate-params.js";
import { IdParamDto } from "../../../common/dtos/id-param.dto.js";

/**
 * Rutas de caja. Solo ADMIN y MANAGER (`cash:*`): un USER recibe 403.
 * La ruta literal (`/current`) va antes de `/sessions/:id`.
 */
const router = Router();

router.use(authenticate);

router.post(
  "/open",
  //   requirePermission('cash:create'),
  validateDto(OpenCashDto),
  asyncHandler(openCashController),
);
router.get(
  "/current",
  // requirePermission('cash:read'),
  asyncHandler(getCurrentCashController),
);

router.post(
  "/movements",
  //   requirePermission('cash:create'),
  validateDto(CreateCashMovementDto),
  asyncHandler(createCashMovementController),
);
router.post(
  "/close",
  //   requirePermission('cash:update'),
  validateDto(CloseCashDto),
  asyncHandler(closeCashController),
);

router.get(
  "/sessions",
  //   requirePermission('cash:read'),
  validateQuery(ListCashSessionsQueryDto),
  asyncHandler(listCashSessionsController),
);
router.get(
  "/sessions/:id",
  //   requirePermission('cash:read'),
  validateParams(IdParamDto),
  asyncHandler(getCashSessionByIdController),
);

export default router;
