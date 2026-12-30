import type { FieldErrors } from "../../errors/AppError.js";
import { ValidationError } from "../../errors/http-errors.js";
import type {
  ProductOptionGroupInputDto,
  ProductVariantInputDto,
} from "./dtos/inventory.dto.ts.js";

/**
 * Validación del árbol del catálogo (variantes + grupos de opciones).
 *
 * class-validator valida la FORMA de cada campo (tipos, longitudes,
 * enteros >= 0), pero las reglas que cruzan varios campos viven aquí,
 * en el servicio, con 422 y mapa por campo — igual que las reglas
 * condicionales de los pedidos (`orders.dto.ts`).
 *
 * Reglas:
 * - Cada variante trae atributos no vacíos (clave y valor, texto).
 * - No hay dos variantes con la misma combinación de atributos.
 * - SINGLE y MULTIPLE exigen al menos una opción.
 * - BOOLEAN y TEXT exigen exactamente una opción.
 */

// attributesKey = clave de atributos: la combinación en forma canónica (claves ordenadas) para comparar variantes sin importar el orden en que llegaron.
export function attributesKey(attributes: Record<string, string>): string {
  const entries = Object.entries(attributes).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return JSON.stringify(entries);
}

// validateCatalogTree = validar árbol del catálogo: revisa variantes y grupos de opciones; si algo no cuadra, 422 por campo.
export function validateCatalogTree(
  variants: ProductVariantInputDto[] | undefined,
  optionGroups: ProductOptionGroupInputDto[] | undefined,
): void {
  const errors: FieldErrors = {};

  for (let i = 0; i < (variants ?? []).length; i += 1) {
    const variant = variants![i];
    const attributes = variant!.attributes;
    if (
      !attributes ||
      typeof attributes !== "object" ||
      Array.isArray(attributes)
    ) {
      errors[`variants[${i}].attributes`] =
        "Los atributos de la variante deben ser un objeto.";
      continue;
    }
    const entries = Object.entries(attributes);
    if (entries.length === 0) {
      errors[`variants[${i}].attributes`] =
        "Cada variante necesita al menos un atributo (ej. Color, Talla).";
      continue;
    }
    for (const [key, value] of entries) {
      if (typeof key !== "string" || key.trim() === "") {
        errors[`variants[${i}].attributes`] =
          "Los atributos no pueden tener claves vacías.";
        break;
      }
      if (typeof value !== "string" || value.trim() === "") {
        errors[`variants[${i}].attributes`] =
          "Los valores de los atributos deben ser texto no vacío.";
        break;
      }
    }
  }

  // Duplicados: dos variantes con la misma combinación no pueden
  // existir — el pedido no sabría de cuál descontar el stock.
  const seen = new Map<string, number>();
  for (let i = 0; i < (variants ?? []).length; i += 1) {
    const variant = variants![i];
    if (!variant!.attributes || typeof variant!.attributes !== "object")
      continue;
    const key = attributesKey(variant!.attributes);
    const first = seen.get(key);
    if (first !== undefined) {
      errors[`variants[${i}].attributes`] =
        `La combinación de atributos ya existe en la variante ${first + 1}.`;
    } else {
      seen.set(key, i);
    }
  }

  for (let i = 0; i < (optionGroups ?? []).length; i += 1) {
    const group = optionGroups![i];
    const options = group!.options ?? [];
    if (
      (group!.type === "SINGLE" || group!.type === "MULTIPLE") &&
      options.length < 1
    ) {
      errors[`optionGroups[${i}].options`] =
        "El grupo necesita al menos una opción para elegir.";
    }
    if (
      (group!.type === "BOOLEAN" || group!.type === "TEXT") &&
      options.length !== 1
    ) {
      errors[`optionGroups[${i}].options`] =
        "Este tipo de grupo lleva exactamente una opción.";
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new ValidationError("Revisa los datos del formulario.", errors);
  }
}
