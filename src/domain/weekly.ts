import type { Workspace } from "./marketplace";
import { GENERAL, marketplaceName } from "./marketplace";
import {
  computeVariation,
  METRIC_ORDER,
  type MetricId,
  type MetricValue,
  type MonthMetrics,
  type Variation,
} from "./metrics";
import { daysInMonth, isValidPeriod, type CalendarDay } from "./period";
import { ratio } from "./ratio";
import { MAX_CENTS, MAX_PAIRS } from "./record";

export type DailyRecord = {
  clientId: string;
  marketplaceId: string;
  date: string;
  pairsSold: number;
  revenueCents: number;
  adsSpendCents: number;
};
export type WeekTotals = {
  count: number;
  days: number;
  pairs: bigint;
  revenue: bigint;
  ads: bigint;
  metrics: MonthMetrics | null;
};
export const isoDay = ({ year, month, day }: CalendarDay) =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
export function isIsoDay(date: unknown): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year = 0, month = 0, day = 0] = date.split("-").map(Number);
  return isValidPeriod({ year, month }) && day >= 1 && day <= daysInMonth({ year, month });
}
export function shiftDay(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function weekStart(date: string): string {
  if (!isIsoDay(date)) throw Error("Data inválida.");
  return shiftDay(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
}
export const weekDates = (start: string) => Array.from({ length: 7 }, (_, index) => shiftDay(start, index));
const dayFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});
const weekdayFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });
export const formatWeekDay = (date: string) => dayFormat.format(new Date(`${date}T12:00:00Z`));
export const weekdayLabel = (date: string) => weekdayFormat.format(new Date(`${date}T12:00:00Z`));
export const weekLabel = (start: string) => `${formatWeekDay(start)} a ${formatWeekDay(shiftDay(start, 6))}`;

export function isDailyRecord(value: unknown): value is DailyRecord {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.clientId === "string" &&
    typeof r.marketplaceId === "string" &&
    isIsoDay(r.date) &&
    [r.pairsSold, r.revenueCents, r.adsSpendCents].every(
      v => typeof v === "number" && Number.isSafeInteger(v) && v >= 0,
    ) &&
    (r.pairsSold as number) <= MAX_PAIRS &&
    (r.revenueCents as number) <= MAX_CENTS &&
    (r.adsSpendCents as number) <= MAX_CENTS
  );
}
export function dailySignature(rows: readonly DailyRecord[]): string {
  return JSON.stringify(
    rows
      .map(r => [r.clientId, r.marketplaceId, r.date, r.pairsSold, r.revenueCents, r.adsSpendCents])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  );
}
export function summarizeWeekRows(rows: readonly DailyRecord[]): WeekTotals {
  const pairs = rows.reduce((sum, r) => sum + BigInt(r.pairsSold), 0n);
  const revenue = rows.reduce((sum, r) => sum + BigInt(r.revenueCents), 0n);
  const ads = rows.reduce((sum, r) => sum + BigInt(r.adsSpendCents), 0n);
  const days = new Set(rows.map(r => r.date)).size;
  const defined = (num: bigint, den = 1n): MetricValue => ({ defined: true, value: ratio(num, den) });
  return {
    count: rows.length,
    days,
    pairs,
    revenue,
    ads,
    metrics: rows.length
      ? {
          pairs: defined(pairs),
          revenue: defined(revenue),
          ads: defined(ads),
          avgPerDay: defined(pairs, BigInt(days)),
          roas: ads > 0n ? defined(revenue, ads) : { defined: false, reason: "noAds" },
          adsPerPair: pairs > 0n ? defined(ads, pairs) : { defined: false, reason: "noPairs" },
        }
      : null,
  };
}

/** Compara somente células marketplace + dia da semana presentes nas duas semanas. */
export function compareWeekRows(current: readonly DailyRecord[], previous: readonly DailyRecord[]) {
  const key = (r: DailyRecord, shift = 0) =>
    JSON.stringify([r.marketplaceId, shift ? shiftDay(r.date, shift) : r.date]);
  const previousKeys = new Set(previous.map(r => key(r, 7)));
  const now = current.filter(r => previousKeys.has(key(r)));
  const currentKeys = new Set(now.map(r => key(r)));
  const before = previous.filter(r => currentKeys.has(key(r, 7)));
  const currentTotals = summarizeWeekRows(now),
    previousTotals = summarizeWeekRows(before);
  const changes = Object.fromEntries(
    METRIC_ORDER.map(id => [
      id,
      currentTotals.metrics && previousTotals.metrics
        ? computeVariation(currentTotals.metrics[id], previousTotals.metrics[id])
        : { available: false, reason: "noPrevious" },
    ]),
  ) as Record<MetricId, Variation>;
  return { current: currentTotals, previous: previousTotals, changes, cells: now.length, days: currentTotals.days };
}

export function buildWeeklySummary(base: Workspace, clientId: string, scope: string, start: string) {
  const dates = weekDates(start),
    previousStart = shiftDay(start, -7);
  const all = base.dailyRecords.filter(
    r => r.clientId === clientId && (scope === GENERAL || r.marketplaceId === scope),
  );
  const rows = all.filter(r => r.date >= start && r.date <= dates[6]!);
  const previous = all.filter(r => r.date >= previousStart && r.date < start);
  const total = summarizeWeekRows(rows),
    comparison = compareWeekRows(rows, previous);
  const markets = base.marketplaces.filter(
    m => m.clientId === clientId && m.kind === "marketplace" && (scope === GENERAL || scope === m.id),
  );
  const byMarket = markets
    .map(m => {
      const currentRows = rows.filter(r => r.marketplaceId === m.id);
      return {
        id: m.id,
        name: marketplaceName(m),
        total: summarizeWeekRows(currentRows),
        comparison: compareWeekRows(
          currentRows,
          previous.filter(r => r.marketplaceId === m.id),
        ),
        missing: dates.filter(date => !currentRows.some(r => r.date === date)),
      };
    })
    .sort((a, b) =>
      a.total.revenue > b.total.revenue
        ? -1
        : a.total.revenue < b.total.revenue
          ? 1
          : a.name.localeCompare(b.name, "pt-BR"),
    );
  const daily = dates.map(date => {
    const currentRows = rows.filter(r => r.date === date);
    const before = previous.filter(r => r.date === shiftDay(date, -7));
    return { date, total: summarizeWeekRows(currentRows), comparison: compareWeekRows(currentRows, before) };
  });
  return {
    start,
    end: dates[6]!,
    dates,
    rows,
    total,
    comparison,
    byMarket,
    daily,
    expectedCells: markets.length * 7,
    marketCount: markets.length,
  };
}
export type WeeklySummary = ReturnType<typeof buildWeeklySummary>;
export function dailyMoney(total: WeekTotals, id: "revenue" | "ads"): MetricValue | null {
  return total.days ? { defined: true, value: ratio(total[id], BigInt(total.days)) } : null;
}
