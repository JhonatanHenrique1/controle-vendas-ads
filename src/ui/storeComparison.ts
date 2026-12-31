import {
  compareStoreTotals,
  type comparableStoreWindows,
  type consolidateRange,
  type RangeMode,
  type storeGroups,
  type StoreRange,
} from "../domain/consolidated";
import type { comparableYear } from "../domain/consolidatedYear";
import {
  computeVariation,
  METRIC_ORDER,
  PROPORTIONAL_METRICS,
  type MetricChanges,
  type MetricId,
  type MetricValue,
} from "../domain/metrics";
import { ratio } from "../domain/ratio";
import { ticketFromMetrics } from "../domain/ticket";
import { indicators } from "./indicators";
import { count } from "./texts";

export type StoreGroup = ReturnType<typeof storeGroups>[number];
export type StoreSummary = ReturnType<typeof consolidateRange>;
export type StoreWindows = ReturnType<typeof comparableStoreWindows>;
export type YearComparison = ReturnType<typeof comparableYear>;

export const STORE_RANGES: { id: RangeMode; label: string; comparison: string }[] = [
  { id: "month", label: "Mês", comparison: "vs mês anterior" },
  { id: "days", label: "30 dias", comparison: "vs 30 dias anteriores" },
  { id: "three", label: "3 meses", comparison: "vs 3 meses anteriores" },
  { id: "six", label: "6 meses", comparison: "vs 6 meses anteriores" },
  { id: "twelve", label: "12 meses", comparison: "vs 12 meses anteriores" },
  { id: "year", label: "Ano inteiro", comparison: "vs ano anterior" },
  { id: "all", label: "Todo o período", comparison: "vs ano anterior, no mesmo intervalo" },
];

export const STORE_INDICATORS = indicators(
  "pairs",
  "revenue",
  "ads",
  "roas",
  "adsPerPair",
  "avgPerDay",
  "revenuePerDay",
  "adsPerDay",
  "ticketPerPair",
);
export type StoreIndicatorId = (typeof STORE_INDICATORS)[number]["id"];

/** Os números que respondem "como foi o período", em destaque; o restante fica na faixa compacta. */
export const MAIN_INDICATORS: readonly StoreIndicatorId[] = ["revenue", "ads", "roas", "pairs"];
export const DAILY_INDICATORS: readonly StoreIndicatorId[] = [
  "revenuePerDay",
  "avgPerDay",
  "adsPerDay",
  "adsPerPair",
  "ticketPerPair",
];

/** Razões não têm média por loja: quem gasta poucos reais em Ads distorce a conta. */
export const RATIOS: readonly StoreIndicatorId[] = ["roas", "adsPerPair", "ticketPerPair"];

export const storeMetric = (metrics: StoreSummary["totals"] | undefined, id: StoreIndicatorId) =>
  id === "ticketPerPair" ? ticketFromMetrics(metrics) : (metrics?.[id] ?? null);

export const valueTone = (unit: MetricId) =>
  unit === "pairs" || unit === "avgPerDay" ? "metric__value--mint" : "metric__value--lavender";

/**
 * Onde a variação leva ≈. No mês parcial, só nos totais, comparados pelo ritmo diário. No modo Ano
 * (`yearEstimated`), os meses do ano anterior são proporcionais e mudam também o peso nas razões.
 */
export const isEstimatedTrend = (id: StoreIndicatorId, partial: boolean, yearEstimated: boolean | undefined): boolean =>
  yearEstimated ?? (partial && PROPORTIONAL_METRICS.includes(id as MetricId));

/** Média diária que serve de base quando o total é comparado pelo ritmo. */
function dailyBasis(id: StoreIndicatorId): StoreIndicatorId {
  if (id === "pairs") return "avgPerDay";
  if (id === "revenue") return "revenuePerDay";
  return "adsPerDay";
}

/**
 * Com que base duas janelas de vários meses se comparam.
 * same: os mesmos meses lançados nos dois lados. perMonth: faltam meses, então vale a média por mês
 * lançado. perDay: faltam meses e algum foi lançado só em parte, então vale o ritmo diário.
 * none: um dos lados tem menos da metade dos meses, pouco para comparar.
 */
export type WindowBasis =
  | { readonly kind: "same" }
  | {
      readonly kind: "perMonth" | "perDay" | "none";
      readonly current: number;
      readonly previous: number;
      readonly size: number;
    };

/** Metade dos meses, arredondada para cima: 2 de 3, 3 de 6, 6 de 12. */
export const minimumMonths = (size: number): number => Math.ceil(size / 2);

export function windowBasis(windows: StoreWindows, size: number): WindowBasis {
  const current = windows.current.combined,
    previous = windows.previous.combined;
  if (current?.coverage === previous?.coverage) return { kind: "same" };
  const months = (coverage: string | undefined) => (coverage ? coverage.split(",").length : 0);
  const counts = { current: months(current?.coverage), previous: months(previous?.coverage), size };
  if (Math.min(counts.current, counts.previous) < minimumMonths(size)) return { kind: "none", ...counts };
  return { kind: current!.full && previous!.full ? "perMonth" : "perDay", ...counts };
}

const dividedBy = (metric: MetricValue | null, months: number): MetricValue | null =>
  metric?.defined ? { defined: true, value: ratio(metric.value.num, metric.value.den * BigInt(months)) } : metric;

/**
 * Variação e bases de cada indicador: ano contra ano quando há `year`; senão, as duas janelas comparáveis.
 * `size` é o número de meses da janela de 3, 6 ou 12 meses; sem ele, janelas diferentes não se comparam.
 */
export function compareIndicators(windows: StoreWindows, year: YearComparison | null, size: number | null = null) {
  const basis: WindowBasis = !year && size ? windowBasis(windows, size) : { kind: "same" };
  if (basis.kind !== "same") return compareUneven(windows, basis);
  const { current, previous } = year ?? windows;
  const partial = !windows.current.combined?.full || !windows.previous.combined?.full;
  const sameCoverage = windows.current.combined?.coverage === windows.previous.combined?.coverage;
  const windowTrend = compareStoreTotals(windows.current.combined, windows.previous.combined);

  const variationOf = (id: StoreIndicatorId) =>
    computeVariation(
      storeMetric(current.totals, id) ?? { defined: false, reason: "noDays" },
      storeMetric(previous.totals, id),
    );
  /** Variação exibida no quadro de cada indicador. */
  const trendOf = (id: StoreIndicatorId) => {
    if (year) return variationOf(id);
    if (id === "ticketPerPair" || id === "revenuePerDay" || id === "adsPerDay")
      return sameCoverage ? variationOf(id) : null;
    return windowTrend?.changes[id];
  };

  const changes: MetricChanges = Object.fromEntries(METRIC_ORDER.map(id => [id, variationOf(id)]));
  const items = STORE_INDICATORS.map(indicator => {
    const { id } = indicator;
    const proportional = !year && isEstimatedTrend(id, partial, undefined);
    const basis = proportional ? dailyBasis(id) : id;
    return {
      ...indicator,
      proportional,
      currentValue: storeMetric(current.totals, basis),
      priorValue: storeMetric(previous.totals, basis),
      trend: trendOf(id),
      revenueTrend: trendOf(id === "adsPerDay" ? "revenuePerDay" : "revenue"),
      estimate: isEstimatedTrend(id, partial, year?.estimated),
    };
  });
  return { changes, items, basis };
}

/** Janelas com meses diferentes: totais pela média por mês ou pelo ritmo diário, sempre como estimativa. */
function compareUneven(windows: StoreWindows, basis: Exclude<WindowBasis, { kind: "same" }>) {
  const valueOf = (side: "current" | "previous", id: StoreIndicatorId): MetricValue | null => {
    const totals = windows[side].totals;
    if (!PROPORTIONAL_METRICS.includes(id as MetricId)) return storeMetric(totals, id);
    return basis.kind === "perDay"
      ? storeMetric(totals, dailyBasis(id))
      : dividedBy(storeMetric(totals, id), basis[side]);
  };
  const variationOf = (id: StoreIndicatorId) =>
    computeVariation(valueOf("current", id) ?? { defined: false, reason: "noDays" }, valueOf("previous", id));
  const comparable = basis.kind !== "none";
  const changes: MetricChanges = Object.fromEntries(METRIC_ORDER.map(id => [id, variationOf(id)]));
  const items = STORE_INDICATORS.map(indicator => ({
    ...indicator,
    proportional: PROPORTIONAL_METRICS.includes(indicator.id as MetricId),
    currentValue: comparable ? valueOf("current", indicator.id) : null,
    priorValue: comparable ? valueOf("previous", indicator.id) : null,
    trend: comparable ? variationOf(indicator.id) : null,
    revenueTrend: comparable ? variationOf(indicator.id === "adsPerDay" ? "revenuePerDay" : "revenue") : null,
    estimate: true,
  }));
  return { changes, items, basis };
}

/** De quais dias saem as médias diárias ou por que não há números no intervalo. */
export function dailyCoverageText(summary: StoreSummary, selectedCount: number, range: StoreRange): string {
  if (summary.rows.size) {
    if (summary.commonDays)
      return `As médias diárias consolidadas usam ${count(summary.commonDays, "dia", "dias")} em comum.`;
    if (summary.dailyStoreCount)
      return `As médias diárias somam o ritmo de ${summary.dailyStoreCount} de ${count(summary.rows.size, "loja", "lojas")} com lançamento. Cada loja usa os dias dos próprios registros; períodos e datas de corte podem ser diferentes. Lojas sem dias válidos ficam fora dessas médias.`;
    return "Ainda não há dias válidos para calcular as médias diárias.";
  }
  if (!selectedCount) return "Selecione pelo menos uma loja para comparar.";
  if (range.kind === "days")
    return "Sem lançamentos diários nestes 30 dias. Este intervalo usa só os dias lançados no Controle semanal; os fechamentos mensais não são divididos por dia. Lance os dias no Controle semanal ou escolha Mês, 6 meses ou Ano inteiro.";
  return "Sem lançamentos no período para as lojas selecionadas.";
}
