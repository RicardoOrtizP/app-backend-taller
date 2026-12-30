import { Router } from "express";
import { authenticate } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/authorize.js";
import { asyncHandler } from "../../middlewares/async-handler.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import {
  CreateBankAccountDto,
  ListBankAccountsQueryDto,
  UpdateBankAccountDto,
} from "./bank-accounts.dto.js";
import {
  createBankAccountController,
  listBankAccountsController,
  updateBankAccountController,
} from "./bank-accounts.controller.js";
import { validateDto } from "../../middlewares/validate-dto.js";
import { validateParams } from "../../middlewares/validate-params.js";
import { IdParamDto } from "../../common/dtos/id-param.dto.js";

const router = Router();

router.use(authenticate);

router.get(
  "/",
  //   requirePermission('bank-accounts:read'),
  validateQuery(ListBankAccountsQueryDto),
  asyncHandler(listBankAccountsController),
);
router.post(
  "/",
  //   requirePermission('bank-accounts:create'),
  validateDto(CreateBankAccountDto),
  asyncHandler(createBankAccountController),
);
router.patch(
  "/:id",
  //   requirePermission('bank-accounts:update'),
  validateParams(IdParamDto),
  validateDto(UpdateBankAccountDto),
  asyncHandler(updateBankAccountController),
);

export default router;
