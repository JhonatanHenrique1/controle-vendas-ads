import { computeVariation, type MetricValue, type Variation } from "./metrics";
import { monthLabel, type CalendarDay } from "./period";
import { ratio, sumRatios, type Ratio } from "./ratio";
import type { MonthlyRecord } from "./record";
import { trendMonths, type TrendMonth } from "./trend";

export type YearTotals = { readonly revenue: Ratio; readonly pairs: Ratio; readonly ads: Ratio };

/** Um ano contra o anterior, só nos meses lançados nos dois. */
export type YearVersus = {
  readonly year: number;
  /** Meses comparados, de 1 a 12. */
  readonly months: readonly number[];
  /** O ano anterior entrou inteiro e sem redução: a linha dele já é a base da conta. */
  readonly previousWhole: boolean;
  /** Algum mês é parcial e o outro ano entrou reduzido aos mesmos dias. */
  readonly estimate: boolean;
  readonly current: YearTotals;
  readonly before: YearTotals;
  readonly changes: Readonly<Record<"revenue" | "pairs" | "ticket", Variation>>;
};

export type YearRow = {
  readonly year: number;
  /** Meses com lançamento, de 1 a 12. */
  readonly months: readonly number[];
  /** Os doze meses lançados e encerrados. */
  readonly complete: boolean;
  readonly inProgress: boolean;
  readonly totals: YearTotals;
  readonly versus: YearVersus | null;
};

/** Divide duas somas exatas; `null` quando não há por quanto dividir. */
export const divideRatios = (a: Ratio, b: Ratio): Ratio | null =>
  b.num > 0n ? ratio(a.num * b.den, a.den * b.num) : null;
const metric = (value: Ratio | null): MetricValue =>
  value ? { defined: true, value } : { defined: false, reason: "noPairs" };

const totalsOf = (months: readonly TrendMonth[]): YearTotals => ({
  revenue: sumRatios(months.map(month => ratio(month.revenueCents))),
  pairs: sumRatios(months.map(month => ratio(month.pairs))),
  ads: sumRatios(months.map(month => ratio(month.adsCents))),
});

function compareYears(current: readonly TrendMonth[], previousLaunched: number, year: number): YearVersus | null {
  const common = current.flatMap(month => {
    const base = month.versusYear?.base;
    return base?.revenue && base.pairs && base.ads
      ? [{ month, base: { revenue: base.revenue, pairs: base.pairs, ads: base.ads } }]
      : [];
  });
  if (!common.length) return null;
  const now = totalsOf(common.map(({ month }) => month));
  const sum = (key: keyof YearTotals) => sumRatios(common.map(({ base }) => base[key]));
  const before: YearTotals = { revenue: sum("revenue"), pairs: sum("pairs"), ads: sum("ads") };
  const estimate = common.some(({ month }) => month.versusYear!.estimate);
  return {
    year,
    estimate,
    current: now,
    before,
    months: common.map(({ month }) => month.period.month),
    previousWhole: !estimate && common.length === previousLaunched,
    changes: {
      revenue: computeVariation(metric(now.revenue), metric(before.revenue)),
      pairs: computeVariation(metric(now.pairs), metric(before.pairs)),
      // Razão entre as somas dos mesmos meses, nunca a média dos tickets de cada mês.
      ticket: computeVariation(
        metric(divideRatios(now.revenue, now.pairs)),
        metric(divideRatios(before.revenue, before.pairs)),
      ),
    },
  };
}

/** Os anos com lançamento até `lastYear`, do mais novo ao mais antigo. `records` já vem somado por mês. */
export function yearEvolution(records: readonly MonthlyRecord[], lastYear: number, today: CalendarDay): YearRow[] {
  const launched = new Map<number, TrendMonth[]>();
  for (const year of new Set(records.map(record => record.year))) {
    if (year > lastYear) continue;
    const months = trendMonths(
      records,
      Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1 })),
      today,
    );
    launched.set(
      year,
      months.filter(month => !month.missing),
    );
  }
  return [...launched]
    .sort(([a], [b]) => b - a)
    .map(([year, months]): YearRow => ({
      year,
      months: months.map(month => month.period.month),
      complete: months.length === 12 && !months.some(month => month.partial || month.incomplete),
      inProgress: months.some(month => month.partial),
      totals: totalsOf(months),
      versus: compareYears(months, launched.get(year - 1)?.length ?? 0, year - 1),
    }));
}

/** [1, 2, 5, 7, 8, 9] → "Jan, Fev, Mai e Jul a Set". */
export function monthSpans(months: readonly number[]): string {
  const name = (month: number) => monthLabel(month).slice(0, 3);
  const spans: [number, number][] = [];
  for (const month of months) {
    const last = spans.at(-1);
    if (last && last[1] === month - 1) last[1] = month;
    else spans.push([month, month]);
  }
  const parts = spans.flatMap(([from, to]) =>
    to - from > 1 ? [`${name(from)} a ${name(to)}`] : from === to ? [name(from)] : [name(from), name(to)],
  );
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}` : (parts[0] ?? "");
}
