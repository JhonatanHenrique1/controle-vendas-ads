import type { MetricId } from "../domain/metrics";
import type { WeeklySummary } from "../domain/weekly";
import { indicators } from "./indicators";

export const WEEK_METRICS = indicators("revenue", "pairs", "ads", "roas", "adsPerPair", "avgPerDay");

/** Tamanho da barra no gráfico; sem valor definido, a barra fica em zero. */
export const barMagnitude = (total: WeeklySummary["total"], metric: MetricId): number => {
  const v = total.metrics?.[metric];
  return v?.defined ? Number(v.value.num) / Number(v.value.den) : 0;
};
