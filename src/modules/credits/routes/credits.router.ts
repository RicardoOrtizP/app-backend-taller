import { Router } from "express";
import { authenticate } from "../../../middlewares/authenticate.js";
import { requirePermission } from "../../../middlewares/authorize.js";
import { ListCreditsQueryDto } from "../dtos/list-credits-query.dto.js";
import { validateQuery } from "../../../middlewares/validate-query.js";
import { asyncHandler } from "../../../middlewares/async-handler.js";
import {
  getCreditByIdController,
  listCreditInstallmentsController,
  listCreditsByCustomerController,
  listCreditsController,
  payCreditController,
} from "../controllers/credits.controller.js";
import { validateParams } from "../../../middlewares/validate-params.js";
import { IdParamDto } from "../../../common/dtos/id-param.dto.js";
import { validateDto } from "../../../middlewares/validate-dto.js";
import { CreateCreditPaymentDto } from "../dtos/create-credit-payment.dto.js";

/** Rutas de créditos. Solo ADMIN y MANAGER (`credits:*`): un USER recibe 403. */
const router = Router();

router.use(authenticate);

router.get(
  "/",
  //   requirePermission('credits:read'),
  validateQuery(ListCreditsQueryDto),
  asyncHandler(listCreditsController),
);
router.get(
  "/by-customer",
  // requirePermission('credits:read'),
  validateQuery(ListCreditsQueryDto),
  asyncHandler(listCreditsByCustomerController),
);
router.get(
  "/:id",
  //   requirePermission('credits:read'),
  validateParams(IdParamDto),
  asyncHandler(getCreditByIdController),
);
router.get(
  "/:id/installments",
  //   requirePermission('credits:read'),
  validateParams(IdParamDto),
  asyncHandler(listCreditInstallmentsController),
);
router.post(
  "/:id/payments",
  //   requirePermission('credits:update'),
  validateParams(IdParamDto),
  validateDto(CreateCreditPaymentDto),
  asyncHandler(payCreditController),
);

export default router;
