import { IsEmail, IsString, Min, MinLength } from "class-validator";

export class VerifyEmailDto {
  @IsString({ message: "El token de verificación es requerido" })
  @MinLength(32, { message: "El token de verificación no es válido" })
  token!: string;
}

export class ResendVerificationDto {
  @IsString({ message: "El correo es requerido" })
  @IsEmail({}, { message: "El correo no es válido" })
  email!: string;
}
