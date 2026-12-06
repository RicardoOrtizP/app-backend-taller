import { IsInt, IsOptional, IsString, MaxLength, Min } from "class-validator";

export class AdjustStockDto {
  @IsInt({ message: "El stock debe ser un número entero." })
  @Min(0, { message: "El stock no puede ser negativo." })
  stock!: number;

  @IsOptional()
  @IsString({ message: "El motivo debe ser texto." })
  @MaxLength(300, {
    message: "El motivo no puede tener más de 300 caracteres.",
  })
  reason?: string;
}
