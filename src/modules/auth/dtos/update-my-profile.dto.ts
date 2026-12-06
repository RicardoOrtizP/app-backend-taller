// UpdateMyProfileDto = actualizar MI perfil: solo el nombre. El
// correo NO se edita (es la identidad de login y va ligada a la
// verificación) y el rol tampoco (eso es PATCH /users/:id/role, solo
// ADMIN). Como validateDto usa whitelist + forbidNonWhitelisted,

import { Transform } from "class-transformer";
import { IsString, MaxLength, MinLength } from "class-validator";

// mandar `role` o `email` aquí se rechaza con 422.
export class UpdateMyProfileDto {
  @IsString({ message: "El nombre debe ser texto." })
  @MinLength(1, { message: "El nombre es obligatorio." })
  @MaxLength(100, {
    message: "El nombre no puede tener más de 100 caracteres.",
  })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name!: string;
}
