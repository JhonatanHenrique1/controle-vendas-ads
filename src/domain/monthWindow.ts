import type { StoreRange } from "./consolidated";
import { recordCutoff } from "./cutoff";
import type { MarketRecord } from "./marketplace";
import { computeVariation, type Variation } from "./metrics";
import { comparePeriods, daysInMonth, periodKey, samePeriod, type CalendarDay, type Period } from "./period";
import { ratio, type Ratio } from "./ratio";
import { findRecord, type MonthlyRecord } from "./record";

/** O que a janela de meses realmente cobre, para a legenda e os avisos do Consolidado. */
export type WindowInfo = {
  /** Meses pedidos na janela. */
  readonly size: number;
  /** Meses da janela com pelo menos um lançamento. */
  readonly launched: number;
  /** Mês em andamento, quando ele está na janela. */
  readonly inProgress: Period | null;
  /** Meses encerrados lançados só até um dia: o menor corte entre as lojas. */
  readonly shortCut: readonly { period: Period; day: number }[];
};

export function describeWindow(range: StoreRange, records: readonly MarketRecord[], today: CalendarDay): WindowInfo {
  if (range.kind !== "months") return { size: 0, launched: 0, inProgress: null, shortCut: [] };
  const keys = new Set(range.months.map(periodKey));
  const launched = new Set<string>();
  const cuts = new Map<string, number>();
  for (const row of records) {
    const key = periodKey(row);
    if (!keys.has(key)) continue;
    launched.add(key);
    if (comparePeriods(row, today) >= 0) continue;
    const days = recordCutoff(row, today).days;
    if (days !== null && days < daysInMonth(row)) cuts.set(key, Math.min(days, cuts.get(key) ?? days));
  }
  return {
    size: range.months.length,
    launched: launched.size,
    inProgress: range.months.find(month => samePeriod(month, today)) ?? null,
    shortCut: range.months.flatMap(period => {
      const day = cuts.get(periodKey(period));
      return day === undefined ? [] : [{ period, day }];
    }),
  };
}

/** Totais divididos pelos meses encerrados que têm lançamento. O mês em andamento nunca entra. */
export type MonthlyAverage = {
  readonly months: number;
  /** A janela tinha lançamento no mês em andamento, deixado fora da conta. */
  readonly skippedInProgress: boolean;
  readonly pairs: Ratio;
  readonly revenue: Ratio;
  readonly ads: Ratio;
};

export function monthlyAverage(
  records: readonly MarketRecord[],
  range: StoreRange,
  today: CalendarDay,
): MonthlyAverage | null {
  if (range.kind !== "months" || range.months.length < 2) return null;
  const keys = new Set(range.months.map(periodKey));
  const closed = new Set<string>();
  let pairs = 0n,
    revenue = 0n,
    ads = 0n,
    skippedInProgress = false;
  for (const row of records) {
    const key = periodKey(row);
    if (!keys.has(key)) continue;
    if (comparePeriods(row, today) >= 0) {
      skippedInProgress = true;
      continue;
    }
    closed.add(key);
    pairs += BigInt(row.pairsSold);
    revenue += BigInt(row.revenueCents);
    ads += BigInt(row.adsSpendCents);
  }
  if (!closed.size) return null;
  return {
    months: closed.size,
    skippedInProgress,
    pairs: ratio(pairs, closed.size),
    revenue: ratio(revenue, closed.size),
    ads: ratio(ads, closed.size),
  };
}

/** Primeiro e último mês de um intervalo de meses; `null` em dias ou intervalo vazio. */
export function windowBounds(range: StoreRange): { first: Period; last: Period } | null {
  if (range.kind !== "months" || !range.months.length) return null;
  return { first: range.months[0]!, last: range.months.at(-1)! };
}

export type RevenueChange = {
  readonly variation: Variation;
  /** Os dois lados não têm os mesmos meses inteiros: vale a média por mês lançado ou, com mês cortado, o ritmo diário. */
  readonly basis: "total" | "perMonth" | "perDay";
  readonly size: number;
  readonly launched: number;
  readonly previousLaunched: number;
};

/**
 * Faturamento de uma janela de meses encerrados contra outra do mesmo tamanho. `records` já vem somado
 * por mês. Exige pelo menos metade dos meses lançados em cada lado, como nos totais do Consolidado.
 */
export function revenueChange(
  records: readonly MonthlyRecord[],
  current: readonly Period[],
  previous: readonly Period[],
  today: CalendarDay,
): RevenueChange | null {
  const side = (periods: readonly Period[]) => {
    const rows = periods.flatMap(period => findRecord(records, period) ?? []);
    const days = rows.map(row => recordCutoff(row, today).days);
    return {
      count: rows.length,
      revenue: rows.reduce((sum, row) => sum + BigInt(row.revenueCents), 0n),
      days: days.includes(null) ? null : days.reduce<number>((sum, value) => sum + value!, 0),
      cut: rows.some((row, i) => days[i] === null || days[i]! < daysInMonth(row)),
    };
  };
  const now = side(current),
    before = side(previous),
    size = current.length;
  if (!now.count || !before.count || Math.min(now.count, before.count) < Math.ceil(size / 2)) return null;
  const perDay = now.cut || before.cut;
  if (perDay && (!now.days || !before.days)) return null;
  const value = (part: typeof now) => ({
    defined: true as const,
    value: ratio(part.revenue, perDay ? part.days! : part.count),
  });
  return {
    variation: computeVariation(value(now), value(before)),
    basis: perDay ? "perDay" : now.count === size && before.count === size ? "total" : "perMonth",
    size,
    launched: now.count,
    previousLaunched: before.count,
  };
}
