/**
 * Rangos de fecha para filtros (`?from=YYYY-MM-DD&to=YYYY-MM-DD`).
 *
 * Por qué existe: cada lista (historial, ranking, sesiones de caja)
 * filtraba fechas a su manera y era fácil equivocarse con el día
 * final. Aquí hay UNA regla: `from` es inclusivo desde las 00:00
 * UTC del día, `to` es inclusivo hasta el final del día, y se
 * expresa como `endExclusive` = las 00:00 UTC del día SIGUIENTE
 * (así `>= start AND < endExclusive` cubre el día completo sin
 * depender de milisegundos).
 */
export interface DateRangeBounds {
  /** Inclusivo, o undefined si no hay `from`. */
  start?: string;
  /** Exclusivo (00:00 UTC del día después de `to`), o undefined si no hay `to`. */
  endExclusive?: string;
}

function localMidnight(dateStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year!, month! - 1, day);
}

export function dateRangeBounds(from?: string, to?: string): DateRangeBounds {
  const bounds: DateRangeBounds = {};
  // if (from) bounds.start = `${from}T00:00:00.000Z`;
  if (from) bounds.start = localMidnight(from).toISOString();
  if (to) {
    const endExclusive = localMidnight(to);
    endExclusive.setDate(endExclusive.getDate() + 1);
    bounds.endExclusive = endExclusive.toISOString();
  }
  // if (to) {
  //   const nextDay = new Date(`${to}T00:00:00.000Z`);
  //   nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  //   bounds.endExclusive = nextDay.toISOString();
  // }
  return bounds;
}
