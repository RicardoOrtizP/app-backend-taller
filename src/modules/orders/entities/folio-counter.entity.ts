import { Column, Entity, PrimaryColumn } from "typeorm";

/**
 * FolioCounter = contador de folios: una fila por año con el último
 * número consecutivo usado en ese año.
 *
 * El folio del pedido es `FOL` + año + número de 6 dígitos con
 * ceros (`FOL2026000001`), y el número reinicia cada año porque
 * cada año tiene su propia fila (ver `nextFolio` en
 * `orders.service.ts`). La fila se crea sola con el primer pedido
 * del año, en `lastNumber: 0`, y de ahí el primer folio es el 000001.
 *
 * No hay filas de más: un año sin pedidos no tiene fila, y un año
 * con pedidos tiene exactamente una.
 */
@Entity({ name: "folio_counters" })
export class FolioCounterEntity {
  /** Año del contador (2026, 2027...). Es la llave: un contador por año. */
  @PrimaryColumn({ type: "int" })
  year!: number;

  /** Último número consecutivo usado en ese año. Empieza en 0. */
  @Column({ type: "int", default: 0 })
  lastNumber!: number;
}
