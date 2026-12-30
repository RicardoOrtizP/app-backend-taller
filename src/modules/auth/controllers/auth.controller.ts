import type { Request, Response } from "express";
import type {
  AdminSetPasswordDto,
  ChangePasswordDto,
  LoginDto,
  RegisterUserDto,
  RequestResetPasswordDto,
  ResetPasswordDto,
} from "../dtos/auth.dto.js";
import {
  changePassword,
  getMe,
  login,
  logout,
  logoutAll,
  refresh,
  register,
  register2,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  setUserPasswordAsAdmin,
  updateMyProfile,
  verifyEmail,
  verifyEmailManually,
} from "../services/auth.service.js";
import type { SessionMeta } from "../types/auth.types.js";
import {
  clearRefreshCookie,
  REFRESH_COOKIE,
  setRefreshCookie,
} from "../services/refresh-cookie.service.js";
import { getAuthUser } from "../../../middlewares/authenticate.js";
import type {
  ResendVerificationDto,
  VerifyEmailDto,
} from "../dtos/verify-email.dto.js";
import type { UpdateMyProfileDto } from "../dtos/update-my-profile.dto.js";
import type { IdParamDto } from "../../../common/dtos/id-param.dto.js";

function sessionMeta(req: Request): SessionMeta {
  return { userAgent: req.get("user-agent")!, ip: req.ip! };
}

function refreshFromCookie(req: Request): string | undefined {
  const cookies = (req as Request & { cookies?: Record<string, string> })
    .cookies;
  return cookies?.[REFRESH_COOKIE];
}

export const registerController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  // const result = await register(req.body as RegisterUserDto, sessionMeta(req));
  // setRefreshCookie(res, result.refreshToken);
  // res.json({ user: result.user, accessToken: result.accessToken });
  res
    .status(201)
    .json(await register2(req.body as RegisterUserDto, sessionMeta(req)));
};

export const loginController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const result = await login(req.body as LoginDto, sessionMeta(req));
  setRefreshCookie(res, result.refreshToken);
  res.json({ user: result.user, accessToken: result.accessToken });
};

export const refreshController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const result = await refresh(refreshFromCookie(req) ?? "", sessionMeta(req));
  setRefreshCookie(res, result.refreshToken);
  // El frontend expera solo accessToken
  res.json({ accessToken: result.accessToken });
};

export const logoutController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  console.log(req);
  await logout(refreshFromCookie(req));
  clearRefreshCookie(res);
  res.json({ message: "Sesión cerrada." });
};

export const logoutAllController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  await logoutAll(getAuthUser(res).id);
  clearRefreshCookie(res);
  res.json({ message: "Sesiones cerrada en todos los dispositivos." });
};

export const meController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(await getMe(getAuthUser(res).id));
};

export const requestResetController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  await requestPasswordReset((req.body as RequestResetPasswordDto).email);
  res.json({
    message: "Si el correo existe, recibirás el enlace de recuperación.",
  });
};

export const resetPasswordController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  await resetPassword(req.body as ResetPasswordDto);
  res.json({ message: "Contraseña actualizada. Inicia sesión de nuevo." });
};

export const changePasswordController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  await changePassword(getAuthUser(res).id, req.body as ChangePasswordDto);
  clearRefreshCookie(res);
  res.json({ message: "Contraseña actualizada. Inicia sesión de nuevo." });
};

export const verifyEmailController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(await verifyEmail(req.body as VerifyEmailDto));
};
export const resendVerificationController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(await resendVerification(req.body as ResendVerificationDto));
};

export const updateMyProfileController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  res.json(
    await updateMyProfile(getAuthUser(res).id, req.body as UpdateMyProfileDto),
  );
};

// ---------------------------------------------------------------------------------------------------------------
// verifyEmailManuallyController = controlador de verificación
// manual: el ADMIN que verifica sale del token, nunca del body.
export const verifyEmailManuallyController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  res.json(await verifyEmailManually(params.id, getAuthUser(res).id));
};

// setUserPasswordAsAdminController = controlador de poner contraseña
// como ADMIN: quién lo hace sale del token, nunca del body, y la
// contraseña nueva solo viaja en el body de la petición (nunca se
// devuelve ni se registra en logs).
export const setUserPasswordAsAdminController = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const params = req.params as unknown as IdParamDto;
  res.json(
    await setUserPasswordAsAdmin(
      params.id,
      getAuthUser(res).id,
      req.body as AdminSetPasswordDto,
    ),
  );
};
