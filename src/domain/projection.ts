import { recordCutoff, type CutoffKind } from "./cutoff";
import { compareMetrics, computeMetrics, computeVariation, type MetricChanges, type Variation } from "./metrics";
import { summarizePeriods } from "./aggregate";
import { periodKey } from "./period";
import {
  comparePeriods,
  countedDays,
  daysInMonth,
  formatDayMonth,
  previousPeriod,
  type CalendarDay,
  type Period,
} from "./period";
import { ratio, type Ratio } from "./ratio";
import { findRecord, type MonthlyRecord } from "./record";

export const PROJECTION_ORDER = ["pairs", "revenue", "ads"] as const;
export type ProjectionMetricId = (typeof PROJECTION_ORDER)[number];

export type ProjectionMetric = {
  readonly daily: Ratio;
  readonly closing: Ratio;
  /** Compara ritmos diários, não totais de meses com durações diferentes. */
  readonly versusPrevious: Variation;
  readonly versusHistory: Variation;
};

export type MonthProjection = {
  readonly period: Period;
  readonly elapsedDays: number;
  readonly totalDays: number;
  readonly through: string | null;
  readonly previousPeriod: Period;
  readonly historyMonths: number;
  readonly historyDays: number;
  readonly metrics: Readonly<Record<ProjectionMetricId, ProjectionMetric>> | null;
  /** Totais salvos de que a projeção saiu; ausentes sem projeção. */
  readonly totals?: Readonly<Record<ProjectionMetricId, number>>;
  readonly unavailable: "noRecord" | "noDays" | "mixedCutoff" | "aheadCutoff" | null;
  /** Como a data de corte do mês foi definida (null sem lançamento). */
  readonly cutoffKind: CutoffKind | null;
  readonly previousEfficiency?: MetricChanges | null;
  readonly historyEfficiency?: MetricChanges | null;
};

const FIELD = {
  pairs: "pairsSold",
  revenue: "revenueCents",
  ads: "adsSpendCents",
} as const;

function variation(current: Ratio, previous: Ratio | null): Variation {
  return computeVariation(
    { defined: true, value: current },
    previous === null ? null : { defined: true, value: previous },
  );
}

/**
 * Recebe somente os registros do cliente ativo. Projeta apenas o mês corrente, dividindo os
 * totais pelos dias da data de corte salva (sem data: até ontem, como na média do painel).
 * Não escreve projeções na base. Frações exatas evitam arredondar as médias antes de projetar.
 * Histórico = soma dos totais ÷ soma dos dias considerados de todos os meses anteriores
 * cadastrados. Lacunas e consolidados com datas de corte diferentes ficam fora; o mês anterior
 * continua sendo o mês de calendário imediatamente anterior.
 */
export function buildMonthProjection(
  records: readonly MonthlyRecord[],
  period: Period,
  today: CalendarDay,
): MonthProjection | null {
  if (comparePeriods(period, today) !== 0) return null;
  const totalDays = daysInMonth(period);
  const record = findRecord(records, period);
  const cutoff = record === null ? null : recordCutoff(record, today);
  const elapsedDays = cutoff === null ? countedDays(period, today) : (cutoff.days ?? 0);
  const before = previousPeriod(period);
  const previous = findRecord(records, before);
  const previousDays = previous === null ? null : recordCutoff(previous, today).days;
  const history = records
    .filter(item => comparePeriods(item, period) < 0)
    .map(item => ({ item, days: recordCutoff(item, today).days }))
    .filter((entry): entry is { item: MonthlyRecord; days: number } => entry.days !== null && entry.days > 0);
  const historyDays = history.reduce((sum, entry) => sum + entry.days, 0);
  const result: Omit<MonthProjection, "metrics" | "unavailable"> = {
    period,
    elapsedDays,
    totalDays,
    through: elapsedDays > 0 ? formatDayMonth({ day: elapsedDays, month: period.month }) : null,
    previousPeriod: before,
    historyMonths: history.length,
    historyDays,
    cutoffKind: cutoff?.kind ?? null,
  };
  if (record === null || elapsedDays === 0) {
    const unavailable = cutoff?.kind === "mixed" ? "mixedCutoff" : cutoff?.kind === "ahead" ? "aheadCutoff" : "noDays";
    return {
      ...result,
      metrics: null,
      unavailable: record === null ? "noRecord" : unavailable,
    };
  }
  const metrics = Object.fromEntries(
    PROJECTION_ORDER.map(id => {
      const field = FIELD[id];
      const daily = ratio(record[field], elapsedDays);
      const historicalTotal = history.reduce((sum, entry) => sum + BigInt(entry.item[field]), 0n);
      return [
        id,
        {
          daily,
          closing: ratio(BigInt(record[field]) * BigInt(totalDays), BigInt(elapsedDays)),
          versusPrevious: variation(daily, previous && previousDays ? ratio(previous[field], previousDays) : null),
          versusHistory: variation(daily, historyDays > 0 ? ratio(historicalTotal, historyDays) : null),
        } satisfies ProjectionMetric,
      ];
    }),
  ) as Record<ProjectionMetricId, ProjectionMetric>;
  const current = computeMetrics(record, today);
  const historicRows = history.map(({ item }) => item);
  const historic = summarizePeriods(historicRows, new Set(historicRows.map(periodKey)), today);
  return {
    ...result,
    metrics,
    unavailable: null,
    totals: { pairs: record.pairsSold, revenue: record.revenueCents, ads: record.adsSpendCents },
    previousEfficiency: compareMetrics(current, previous && previousDays ? computeMetrics(previous, today) : null),
    historyEfficiency: compareMetrics(current, historic.metrics),
  };
}
