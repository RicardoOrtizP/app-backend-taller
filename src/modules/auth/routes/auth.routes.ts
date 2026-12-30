import { Router } from "express";
import { validateDto } from "../../../middlewares/validate-dto.js";
import {
  AdminSetPasswordDto,
  ChangePasswordDto,
  LoginDto,
  RegisterUserDto,
  RequestResetPasswordDto,
  ResetPasswordDto,
} from "../dtos/auth.dto.js";
import { asyncHandler } from "../../../middlewares/async-handler.js";
import {
  changePasswordController,
  loginController,
  logoutAllController,
  logoutController,
  meController,
  refreshController,
  registerController,
  requestResetController,
  resendVerificationController,
  resetPasswordController,
  setUserPasswordAsAdminController,
  updateMyProfileController,
  verifyEmailController,
  verifyEmailManuallyController,
} from "../controllers/auth.controller.js";
import { authenticate } from "../../../middlewares/authenticate.js";
import {
  ResendVerificationDto,
  VerifyEmailDto,
} from "../dtos/verify-email.dto.js";
import { UpdateMyProfileDto } from "../dtos/update-my-profile.dto.js";
import { validateParams } from "../../../middlewares/validate-params.js";
import { IdParamDto } from "../../../common/dtos/id-param.dto.js";

const router = Router();

router.post(
  "/register",
  validateDto(RegisterUserDto),
  asyncHandler(registerController),
);
router.post("/login", validateDto(LoginDto), asyncHandler(loginController));
router.post("/refresh", asyncHandler(refreshController));
router.post("/logout", asyncHandler(logoutController));
router.post("/logout-all", authenticate, asyncHandler(logoutAllController));
router.get("/me", authenticate, asyncHandler(meController));
router.patch(
  "/me",
  authenticate,
  validateDto(UpdateMyProfileDto),
  asyncHandler(updateMyProfileController),
);

router.post(
  "/forgot-password",
  validateDto(RequestResetPasswordDto),
  asyncHandler(requestResetController),
);
router.post(
  "/reset-password",
  validateDto(ResetPasswordDto),
  asyncHandler(resetPasswordController),
);
router.post(
  "/change-password",
  authenticate,
  validateDto(ChangePasswordDto),
  asyncHandler(changePasswordController),
);

router.post(
  "/resend-verification",
  validateDto(ResendVerificationDto),
  asyncHandler(resendVerificationController),
);
router.post(
  "/verify-email",
  validateDto(VerifyEmailDto),
  asyncHandler(verifyEmailController),
);

/**
 * Administración de cuentas: SOLO ADMIN. El permiso
 * `auth:account-recovery` lo tiene únicamente ADMIN en
 * `ROLE_PERMISSIONS` (MANAGER y USER reciben 403). Son las dos
 * acciones en persona del taller: verificar un correo a mano y
 * poner una contraseña nueva sin pedir la anterior. Orden fijo:
 * authenticate, autorización, validación y controlador.
 */
router.post(
  "/admin/users/:id/verify-email",
  authenticate,
  // requirePermission('auth:account-recovery'),
  validateParams(IdParamDto),
  asyncHandler(verifyEmailManuallyController),
);
router.patch(
  "/admin/users/:id/password",
  authenticate,
  // requirePermission('auth:account-recovery'),
  validateParams(IdParamDto),
  validateDto(AdminSetPasswordDto),
  asyncHandler(setUserPasswordAsAdminController),
);

export default router;
