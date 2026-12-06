import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class RestockDto {
  @IsInt({ message: "La cantidad debe ser un número entero." })
  @Min(1, { message: "La cantidad mínima es 1." })
  @Max(100000, { message: "La cantidad máxima es 100000." })
  quantity!: number;

  @IsOptional()
  @IsString({ message: "El motivo debe ser texto." })
  @MaxLength(300, {
    message: "El motivo no puede tener más de 300 caracteres.",
  })
  reason?: string;
}
