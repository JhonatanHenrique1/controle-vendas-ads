import { summarizePeriods } from "./aggregate";
import { recordCutoff } from "./cutoff";
import { marketplaceName, type Workspace } from "./marketplace";
import {
  computeVariation,
  METRIC_ORDER,
  PROPORTIONAL_METRICS,
  type MetricChanges,
  type MetricValue,
  type MonthMetrics,
} from "./metrics";
import {
  comparePeriods,
  daysInMonth,
  MIN_YEAR,
  parsePeriodKey,
  periodKey,
  previousPeriod,
  type CalendarDay,
  type Period,
} from "./period";
import { ratio, sumRatios } from "./ratio";
import { isoDay, shiftDay, summarizeWeekRows } from "./weekly";

export type RangeMode = "month" | "three" | "six" | "twelve" | "year" | "days" | "all";

/** Janelas de vários meses que terminam num mês escolhido. */
export const WINDOW_MONTHS = { three: 3, six: 6, twelve: 12 } as const;
export type WindowMode = keyof typeof WINDOW_MONTHS;
export const isWindowMode = (mode: RangeMode): mode is WindowMode => mode in WINDOW_MONTHS;

/** Último mês de calendário já encerrado. */
export const lastClosedMonth = (today: CalendarDay): Period => previousPeriod({ year: today.year, month: today.month });

/** Fim da janela: o mês escolhido ou, só com meses fechados, o último encerrado quando o escolhido ainda não fechou. */
export function windowEnd(period: Period, today: CalendarDay, closedOnly: boolean): Period {
  const closed = lastClosedMonth(today);
  return closedOnly && comparePeriods(period, closed) > 0 ? closed : period;
}
export type StoreRange = { kind: "months"; months: readonly Period[] } | { kind: "days"; start: string; end: string };

type StoreMetrics = MonthMetrics & { revenuePerDay: MetricValue; adsPerDay: MetricValue };
export type Totals = { metrics: StoreMetrics; days: number | null; full: boolean; coverage: string };

/** `closedOnly` só vale nas janelas de 3, 6 e 12 meses: tira o mês em andamento do fim. */
export function storeRange(
  mode: RangeMode,
  period: Period,
  today: CalendarDay,
  records: readonly Period[] = [],
  closedOnly = false,
): StoreRange {
  if (mode === "all") {
    const ordered = [...records].sort((a, b) => a.year - b.year || a.month - b.month);
    const first = ordered[0],
      last = ordered.at(-1);
    return {
      kind: "months",
      months: first && last ? endingMonths(last, (last.year - first.year) * 12 + last.month - first.month + 1) : [],
    };
  }
  if (mode === "days") {
    const end = isoDay(today);
    return { kind: "days", start: shiftDay(end, -29), end };
  }
  if (isWindowMode(mode))
    return { kind: "months", months: endingMonths(windowEnd(period, today, closedOnly), WINDOW_MONTHS[mode]) };
  const end = mode === "year" ? { year: period.year, month: 12 } : period;
  return { kind: "months", months: endingMonths(end, mode === "month" ? 1 : 12) };
}

function endingMonths(end: Period, count: number): Period[] {
  const result: Period[] = [];
  for (let month = end; result.length < count && month.year >= MIN_YEAR; month = previousPeriod(month))
    result.unshift(month);
  return result;
}

export function previousStoreRange(range: StoreRange): StoreRange {
  if (range.kind === "days") {
    const length = (Date.parse(range.end) - Date.parse(range.start)) / 86_400_000 + 1;
    return { kind: "days", start: shiftDay(range.start, -length), end: shiftDay(range.start, -1) };
  }
  const first = range.months[0];
  return { kind: "months", months: first ? endingMonths(previousPeriod(first), range.months.length) : [] };
}

export function monthlySlices(range: StoreRange): { period: Period; range: StoreRange }[] {
  if (range.kind === "months")
    return range.months.map(period => ({ period, range: { kind: "months", months: [period] } }));
  const result: ReturnType<typeof monthlySlices> = [];
  for (let start = range.start; start <= range.end;) {
    const period = parsePeriodKey(start.slice(0, 7));
    if (!period) break;
    const lastDay = `${periodKey(period)}-${daysInMonth(period)}`;
    const end = lastDay < range.end ? lastDay : range.end;
    result.push({ period, range: { kind: "days", start, end } });
    start = shiftDay(end, 1);
  }
  return result;
}

function withDaily(metrics: MonthMetrics, days: number | null): StoreMetrics {
  const perDay = (metric: MetricValue): MetricValue =>
    days && metric.defined
      ? { defined: true, value: ratio(metric.value.num, metric.value.den * BigInt(days)) }
      : { defined: false, reason: "noDays" };
  return {
    ...metrics,
    avgPerDay: perDay(metrics.pairs),
    revenuePerDay: perDay(metrics.revenue),
    adsPerDay: perDay(metrics.ads),
  };
}

function average(values: readonly MetricValue[]): MetricValue | null {
  const available = values.flatMap(value => (value.defined ? [value.value] : []));
  if (!available.length) return null;
  const sum = sumRatios(available);
  return { defined: true, value: ratio(sum.num, sum.den * BigInt(available.length)) };
}

function groupByStore<T extends { marketplaceId: string }>(entries: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const group = groups.get(entry.marketplaceId);
    if (group) group.push(entry);
    else groups.set(entry.marketplaceId, [entry]);
  }
  return groups;
}

export function consolidateRange(base: Workspace, stores: ReadonlySet<string>, range: StoreRange, today: CalendarDay) {
  const rows = new Map<string, Totals>();
  let combined: Totals | null = null;
  if (range.kind === "months") {
    const offsets = new Map(range.months.map((month, index) => [periodKey(month), index]));
    const keys = new Set(offsets.keys());
    const records = base.records.filter(row => stores.has(row.marketplaceId) && keys.has(periodKey(row)));
    const summarize = (entries: typeof records): Totals | null => {
      const metrics = summarizePeriods(entries, keys, today).metrics;
      if (!metrics) return null;
      const daysByMonth = new Map<string, number | null>();
      let full = true;
      for (const entry of entries) {
        const month = periodKey(entry);
        const days = recordCutoff(entry, today).days;
        const previous = daysByMonth.get(month);
        daysByMonth.set(month, previous === undefined || previous === days ? days : null);
        full &&= days === daysInMonth(entry);
      }
      const days = [...daysByMonth.values()].every(day => day !== null && day > 0)
        ? [...daysByMonth.values()].reduce<number>((sum, day) => sum + (day ?? 0), 0)
        : null;
      const coverage = [...daysByMonth.keys()]
        .map(month => offsets.get(month)!)
        .sort((a, b) => a - b)
        .join(",");
      return { metrics: withDaily(metrics, days), days, full, coverage };
    };
    for (const [id, recordsForStore] of groupByStore(records)) rows.set(id, summarize(recordsForStore)!);
    combined = summarize(records);
  } else {
    const records = base.dailyRecords.filter(
      row => stores.has(row.marketplaceId) && row.date >= range.start && row.date <= range.end,
    );
    const summarize = (entries: typeof records): Totals | null => {
      const { metrics, days } = summarizeWeekRows(entries);
      if (!metrics) return null;
      const coverage = [...new Set(entries.map(row => (Date.parse(row.date) - Date.parse(range.start)) / 86_400_000))]
        .sort((a, b) => a - b)
        .join(",");
      return { metrics: withDaily(metrics, days), days, full: true, coverage };
    };
    for (const [id, recordsForStore] of groupByStore(records)) rows.set(id, summarize(recordsForStore)!);
    combined = summarize(records);
  }
  const entries = [...rows.values()];
  const dailyEntries = entries.filter(row => row.metrics.avgPerDay.defined);
  const dailyBasis =
    combined &&
    (combined.days === null || entries.some(row => row.coverage !== combined?.coverage || row.days !== combined?.days))
      ? "perStore"
      : "common";
  if (combined && dailyBasis === "perStore") {
    const metrics = { ...combined.metrics };
    // Cortes diferentes: soma exata dos ritmos das lojas, sem assumir dados ausentes como zero.
    for (const id of ["avgPerDay", "revenuePerDay", "adsPerDay"] as const) {
      const values = dailyEntries.flatMap(row => (row.metrics[id].defined ? [row.metrics[id].value] : []));
      metrics[id] = values.length ? { defined: true, value: sumRatios(values) } : { defined: false, reason: "noDays" };
    }
    combined = { ...combined, days: null, metrics };
  }
  if (!combined)
    return { rows, totals: null, averages: null, commonDays: null, combined: null, dailyBasis, dailyStoreCount: 0 };
  const averages = Object.fromEntries(
    (Object.keys(combined.metrics) as (keyof StoreMetrics)[]).map(id => [
      id,
      average(entries.map(row => row.metrics[id])),
    ]),
  ) as Record<keyof StoreMetrics, MetricValue | null>;
  return {
    rows,
    totals: combined.metrics,
    averages,
    commonDays: combined.days,
    combined,
    dailyBasis,
    dailyStoreCount: dailyEntries.length,
  };
}

/** Mesmo recorte registrado nas duas janelas. Em meses parciais, compara ritmos diários. */
export function compareStoreTotals(
  current?: Totals | null,
  previous?: Totals | null,
): { changes: MetricChanges; estimate: boolean } | null {
  if (!current || !previous || current.coverage !== previous.coverage) return null;
  const estimate = !current.full || !previous.full;
  const changes: Partial<Record<keyof MonthMetrics, ReturnType<typeof computeVariation>>> = {};
  for (const id of METRIC_ORDER) {
    if (estimate && PROPORTIONAL_METRICS.includes(id)) {
      const daily = id === "revenue" ? "revenuePerDay" : id === "ads" ? "adsPerDay" : "avgPerDay";
      changes[id] = computeVariation(current.metrics[daily], previous.metrics[daily]);
    } else {
      changes[id] = computeVariation(current.metrics[id], previous.metrics[id]);
    }
  }
  return { changes, estimate };
}

/**
 * Janela atual e anterior recalculadas só com as lojas lançadas nas duas, como no modo Ano.
 * Loja sem lançamento num dos períodos fica fora da variação: ausência não é venda zero.
 */
export function comparableStoreWindows(
  base: Workspace,
  stores: ReadonlySet<string>,
  range: StoreRange,
  today: CalendarDay,
) {
  const before = previousStoreRange(range);
  const currentRows = consolidateRange(base, stores, range, today).rows;
  const previousRows = consolidateRange(base, stores, before, today).rows;
  const ids = [...stores];
  const common = new Set(ids.filter(id => currentRows.has(id) && previousRows.has(id)));
  return {
    common,
    onlyCurrent: ids.filter(id => currentRows.has(id) && !previousRows.has(id)),
    onlyPrevious: ids.filter(id => previousRows.has(id) && !currentRows.has(id)),
    current: consolidateRange(base, common, range, today),
    previous: consolidateRange(base, common, before, today),
  };
}

export function storeGroups(base: Workspace) {
  const recorded = new Set([...base.records, ...base.dailyRecords].map(record => record.marketplaceId));
  const groups = new Map(
    base.clients.map(client => [
      client.id,
      {
        ...client,
        stores: [] as { id: string; name: string }[],
      },
    ]),
  );
  for (const store of base.marketplaces) {
    if (store.kind === "legacy" && !recorded.has(store.id)) continue;
    groups.get(store.clientId)?.stores.push({ id: store.id, name: marketplaceName(store) });
  }
  return [...groups.values()].filter(group => group.stores.length > 0);
}
