import { Router } from "express";
import { authenticate } from "../../../middlewares/authenticate.js";
import { validateParams } from "../../../middlewares/validate-params.js";
import { PhoneParamDto } from "../dtos/phone-param.dto.js";
import { asyncHandler } from "../../../middlewares/async-handler.js";
import {
  findCustomerByIdController,
  findCustomerByPhoneController,
  listCustomersController,
  registerCustomerController,
} from "../controllers/customers.controller.js";
import { validateDto } from "../../../middlewares/validate-dto.js";
import { RegisterCustomerDto } from "../dtos/register-customer.dto.js";
import { IdParamDto } from "../../../common/dtos/id-param.dto.js";
import { validateQuery } from "../../../middlewares/validate-query.js";
import { ListCustomersQueryDto } from "../dtos/list-customer-query.dto.js";

const router = Router();

// router.use(authenticate);

router.get(
  "/",
  validateQuery(ListCustomersQueryDto),
  asyncHandler(listCustomersController),
);

router.get(
  "/by-phone/:phone",
  validateParams(PhoneParamDto),
  asyncHandler(findCustomerByPhoneController),
);

router.get(
  "/:id",
  validateParams(IdParamDto),
  asyncHandler(findCustomerByIdController),
);

router.post(
  "/",
  validateDto(RegisterCustomerDto),
  asyncHandler(registerCustomerController),
);
export default router;
