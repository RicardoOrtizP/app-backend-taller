import { Router } from "express";
import { authenticate } from "../../../middlewares/authenticate.js";
import { validateQuery } from "../../../middlewares/validate-query.js";
import { ListUsersQueryDto, UpdateUserRoleDto } from "../dtos/users.dto.js";
import { asyncHandler } from "../../../middlewares/async-handler.js";
import {
  deleteUserController,
  getUserByIdController,
  listUsersController,
  updateUserRoleController,
} from "../controllers/user.controller.js";
import {
  requirePermission,
  requireRole,
} from "../../../middlewares/authorize.js";
import { validateParams } from "../../../middlewares/validate-params.js";
import { IdParamDto } from "../../../common/dtos/id-param.dto.js";
import { getUserById } from "../services/user.service.js";
import { validateDto } from "../../../middlewares/validate-dto.js";

const router = Router();

// usa el middleware de autenticación
router.use(authenticate);

router.get(
  "/" /*,requirePermission('users:read')*/,
  validateQuery(ListUsersQueryDto),
  asyncHandler(listUsersController),
);

router.get(
  "/:id",
  validateParams(IdParamDto),
  asyncHandler(getUserByIdController),
);

router.patch(
  "/:id/role" /*, requireRole('ADMIN')*/,
  validateParams(IdParamDto),
  validateDto(UpdateUserRoleDto),
  asyncHandler(updateUserRoleController),
);

router.delete(
  "/:id" /**requireRole('ADMIN), */,
  validateParams(IdParamDto),
  asyncHandler(deleteUserController),
);
export default router;
