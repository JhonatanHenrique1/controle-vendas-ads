import { summarizePeriods } from "./aggregate";
import { buildMonthView, PROPORTIONAL_METRICS, type MetricId, type MonthView, type Variation } from "./metrics";
import { comparePeriods, periodKey, type CalendarDay, type Period } from "./period";
import type { MonthlyRecord } from "./record";

/**
 * O mês nas visões do ano. Um mês futuro lançado antes da hora não é comparado com o mês em
 * andamento: seriam dias parciais contra um mês cheio, e a alta seria inventada.
 */
export function buildYearMonthView(
  records: readonly MonthlyRecord[],
  period: Period,
  today: CalendarDay,
  before?: Period,
): MonthView {
  const view = buildMonthView(records, period, today, before);
  if (
    !view.variations ||
    !view.previousRecord ||
    comparePeriods(period, today) <= 0 ||
    comparePeriods(view.previousPeriod, today) !== 0
  )
    return view;
  const noBase: Variation = { available: false, reason: "noDays" };
  return {
    ...view,
    variations: { ...view.variations, ...Object.fromEntries(PROPORTIONAL_METRICS.map(id => [id, noBase])) } as Record<
      MetricId,
      Variation
    >,
  };
}

/** Compara apenas competências completas presentes nos dois anos. */
export function buildYearSummary(records: readonly MonthlyRecord[], year: number, today: CalendarDay) {
  const months = Array.from({ length: 12 }, (_, index) =>
    buildYearMonthView(records, { year, month: index + 1 }, today),
  );
  const comparable = months.filter(
    month =>
      month.cutoff?.kind === "complete" &&
      buildMonthView(records, { year: year - 1, month: month.period.month }, today).cutoff?.kind === "complete",
  );
  const keys = (selectedYear: number, selected = months) =>
    new Set(selected.map(({ period }) => periodKey({ year: selectedYear, month: period.month })));
  return {
    months,
    /** Os mesmos 12 meses, comparados com o mesmo mês do ano anterior. */
    yearAgo: months.map(({ period }) =>
      buildYearMonthView(records, period, today, { year: year - 1, month: period.month }),
    ),
    total: summarizePeriods(records, keys(year), today),
    comparableCount: comparable.length,
    currentComparable: summarizePeriods(records, keys(year, comparable), today),
    previousComparable: summarizePeriods(records, keys(year - 1, comparable), today),
  };
}
