/**
 * DTOs de cuentas bancarias. class-validator, NO Zod (Zod solo vive
 * en el frontend). La regla de duplicado (misma cuenta activa con el
 * mismo titular + terminación) cruza la BD, así que se valida en el
 * servicio con 422 y mapa por campo.
 */

import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

// trimString = recortar texto: quita espacios al inicio y al final si
// el valor es texto; si no es texto lo deja pasar para que
// class-validator lo rechace con su mensaje.
const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim() : value;

/** Crear una cuenta destino: titula + terminacion */
export class CreateBankAccountDto {
  @Transform(trimString)
  @IsString({ message: "El titular debe ser texto." })
  @MinLength(1, { message: "Escribe el titular de la cuenta." })
  @MaxLength(120, {
    message: "El titular no puede tener más de 120 caracteres.",
  })
  holderName!: string;

  @Transform(trimString)
  @IsString({ message: "La terminación debe ser texto." })
  @Matches(/^\d{3,10}$/, {
    message:
      "La terminación debe ser de 3 a 10 dígitos (solo la terminación, no el número completo).",
  })
  accountEnding!: string;
}

/**
 * Editar una cuenta: todo opcional, lo que no viene no se toca.
 * `isActive: false` la da de baja (no hay DELETE: los abonos viejos
 * conservan su etiqueta). Reactivarla vuelve a pasar por la regla de
 * duplicado contra las cuentas activas.
 */
export class UpdateBankAccountDto {
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: "El titular debe ser texto." })
  @MinLength(1, { message: "Escribe el titular de la cuenta." })
  @MaxLength(120, {
    message: "El titular no puede tener más de 120 caracteres.",
  })
  holderName?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: "La terminación debe ser texto." })
  @Matches(/^\d{3,10}$/, {
    message:
      "La terminación debe ser de 3 a 10 dígitos (solo la terminación, no el número completo).",
  })
  accountEnding?: string;

  @IsOptional()
  @IsBoolean({ message: "isActive debe ser verdadero o falso." })
  isActive?: boolean;
}

/**
 * Query de `GET /api/bank-accounts`: filtro opcional por activas.
 * El query llega como texto ('true'/'false'): el Transform lo pasa a
 * booleano, igual que `onlyCustom` en el ranking de pedidos. Sin
 * filtro devuelve todas (activas e inactivas).
 */
export class ListBankAccountsQueryDto {
  @IsOptional()
  @Transform(({ value }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  @IsBoolean({ message: "isActive debe ser verdadero o falso." })
  isActive?: boolean;
}

/** Parámetro `:id` de las rutas de cuentas: UUID v4, validado antes de tocar la BD. */
export class BankAccountIdParamsDto {
  @IsUUID("4", { message: "El id debe ser un UUID válido." })
  id!: string;
}
