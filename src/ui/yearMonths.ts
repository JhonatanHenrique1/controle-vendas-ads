import { summarizeDailyMoney, summarizePeriods } from "../domain/aggregate";
import { EMPTY_VALUE, formatMetric, formatVariation } from "../domain/format";
import { scopedRecords, type Marketplace, type Workspace } from "../domain/marketplace";
import {
  computeDailyMetrics,
  PROPORTIONAL_METRICS,
  type DailyMetrics,
  type MetricId,
  type MonthMetrics,
  type MonthView,
} from "../domain/metrics";
import { periodKey, type CalendarDay, type Period } from "../domain/period";
import type { MonthlyRecord } from "../domain/record";
import { ticketFromMetrics } from "../domain/ticket";
import { indicators } from "./indicators";

export const YEAR_METRICS = indicators("pairs", "revenue", "ads", "roas", "adsPerPair", "avgPerDay");
export const YEAR_METRIC_IDS = YEAR_METRICS.map(item => item.id);
const PARTIAL = new Set(["saved", "stale", "assumed", "incomplete", "mixed", "ahead"]);

type DailyMoneyText = { readonly revenue: string; readonly ads: string };

/** Um mês do resumo do ano, com os textos prontos para o gráfico e a tabela. */
export type YearMonth = {
  readonly period: Period;
  readonly record: MonthlyRecord | null;
  readonly view: MonthView;
  readonly partial: boolean;
  readonly daily: DailyMoneyText;
  readonly formatted: Record<MetricId, string>;
  readonly changeLabels: Record<MetricId, string>;
};

export type MarketTotal = {
  readonly market: Marketplace;
  readonly values: readonly string[];
  readonly daily: DailyMoneyText;
  readonly ticket: string;
};

const keysOf = (year: number, months: number[]) => new Set(months.map(month => periodKey({ year, month })));
const dailyMoneyText = (daily: Pick<DailyMetrics, "revenue" | "ads"> | null): DailyMoneyText => ({
  revenue: daily ? formatMetric("revenue", daily.revenue) : EMPTY_VALUE,
  ads: daily ? formatMetric("ads", daily.ads) : EMPTY_VALUE,
});

export function ticketText(metrics: MonthMetrics | null): string {
  const ticket = ticketFromMetrics(metrics);
  return ticket ? formatMetric("revenue", ticket) : EMPTY_VALUE;
}

/** A comparação supõe ritmo uniforme no mês de base: aparece com "≈". */
export const isEstimate = (view: MonthView, id: MetricId): boolean =>
  view.comparison.kind === "proportional" && PROPORTIONAL_METRICS.includes(id);

function changeLabel(view: MonthView, id: MetricId): string {
  const variation = view.variations?.[id];
  return variation?.available
    ? `${isEstimate(view, id) ? "≈ " : ""}${formatVariation(variation.tenthsOfPercent)}`
    : EMPTY_VALUE;
}

export function buildYearMonths(views: readonly MonthView[], today: CalendarDay): YearMonth[] {
  return views.map(view => ({
    period: view.period,
    record: view.record,
    view,
    partial: view.cutoff !== null && PARTIAL.has(view.cutoff.kind),
    daily: dailyMoneyText(view.record ? computeDailyMetrics(view.record, today) : null),
    formatted: Object.fromEntries(
      YEAR_METRIC_IDS.map(id => [id, view.metrics ? formatMetric(id, view.metrics[id]) : EMPTY_VALUE]),
    ) as Record<MetricId, string>,
    changeLabels: Object.fromEntries(YEAR_METRIC_IDS.map(id => [id, changeLabel(view, id)])) as Record<
      MetricId,
      string
    >,
  }));
}

export function monthStatus({ record, view, partial }: YearMonth): string {
  if (!record) return "Sem lançamento";
  const cutoff = view.cutoff;
  if (cutoff?.kind === "future") return "Período futuro";
  if (cutoff?.kind === "mixed") return "Datas de corte diferentes";
  if (cutoff?.kind === "ahead") return "Data de corte posterior a ontem";
  if (!partial) return "Mês completo";
  return cutoff?.days ? `Parcial até o dia ${cutoff.days}` : "Parcial";
}

export function buildMarketTotals(
  base: Workspace,
  clientId: string,
  markets: readonly Marketplace[],
  year: number,
  today: CalendarDay,
): MarketTotal[] {
  return markets.map(market => {
    const rows = scopedRecords(base, clientId, market.id);
    const summary = summarizePeriods(
      rows,
      keysOf(
        year,
        rows.filter(r => r.year === year).map(r => r.month),
      ),
      today,
    );
    return {
      market,
      values: YEAR_METRIC_IDS.map(id => (summary.metrics ? formatMetric(id, summary.metrics[id]) : EMPTY_VALUE)),
      daily: dailyMoneyText(summarizeDailyMoney(summary)),
      ticket: ticketText(summary.metrics),
    };
  });
}
