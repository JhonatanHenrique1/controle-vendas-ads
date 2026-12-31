import { recordCutoff } from "./cutoff";
import { daysInMonth, previousPeriod, type CalendarDay, type Period } from "./period";
import { ratio, roundScaled, type Ratio } from "./ratio";
import { findRecord, type MonthlyRecord } from "./record";

/** Um lado da comparação: um mês, ou a soma de alguns meses para tirar a média. */
export type Side = {
  readonly pairs: bigint;
  readonly revenue: bigint;
  readonly ads: bigint;
  /** Dias que os totais cobrem; `null` quando não dá para saber. */
  readonly days: number | null;
  readonly months: number;
  /** Todos os meses do lado estão fechados. */
  readonly full: boolean;
};

function sideOf(found: readonly MonthlyRecord[], today: CalendarDay): Side | null {
  if (found.length === 0) return null;
  let days: number | null = 0,
    full = true;
  for (const record of found) {
    const counted = recordCutoff(record, today).days;
    days = days === null || counted === null ? null : days + counted;
    full &&= counted === daysInMonth(record);
  }
  const sum = (field: "pairsSold" | "revenueCents" | "adsSpendCents") =>
    found.reduce((total, record) => total + BigInt(record[field]), 0n);
  return {
    pairs: sum("pairsSold"),
    revenue: sum("revenueCents"),
    ads: sum("adsSpendCents"),
    days,
    months: found.length,
    full,
  };
}

export function monthSide(records: readonly MonthlyRecord[], period: Period, today: CalendarDay): Side | null {
  const record = findRecord(records, period);
  return record ? sideOf([record], today) : null;
}

/** Os `count` meses de calendário antes de `period`; entram os que têm lançamento. */
export function averageSide(
  records: readonly MonthlyRecord[],
  period: Period,
  today: CalendarDay,
  count = 3,
): Side | null {
  const found: MonthlyRecord[] = [];
  for (let at = previousPeriod(period), i = 0; i < count; i++, at = previousPeriod(at)) {
    const record = findRecord(records, at);
    if (record) found.push(record);
  }
  return sideOf(found, today);
}

export type SideView = {
  /** Totais do lado; na média, o total dividido pelos meses. */
  readonly pairs: Ratio;
  readonly revenue: Ratio;
  readonly ads: Ratio;
  readonly ticket: Ratio | null;
  readonly adsPerPair: Ratio | null;
  readonly adsShare: Ratio | null;
  readonly months: number;
};

export type SideTotals = Pick<SideView, "pairs" | "revenue" | "ads">;

/** Variações em décimos de ponto percentual: -214n = -21,4%. */
export type Decomposition = {
  /** Algum lado é parcial: faturamento, pares e Ads comparam o ritmo diário. */
  readonly estimate: boolean;
  readonly current: SideView;
  readonly base: SideView;
  /** Os valores comparados: iguais aos dos lados ou, com um lado parcial, por dia. */
  readonly compared: { readonly now: SideTotals; readonly before: SideTotals };
  readonly revenue: bigint;
  readonly pairs: bigint;
  readonly ads: bigint | null;
  readonly ticket: bigint | null;
  readonly adsPerPair: bigint | null;
  readonly adsShare: bigint | null;
  /** Quanto da variação do faturamento veio de vender mais ou menos pares, e quanto do ticket. Somam `revenue`. */
  readonly volumeEffect: bigint;
  readonly ticketEffect: bigint;
};

const divide = (num: bigint, den: bigint): Ratio | null => (den === 0n ? null : ratio(num, den));
/** (a − b) ÷ b em décimos de ponto percentual. */
const change = (a: Ratio | null, b: Ratio | null): bigint | null =>
  a === null || b === null || b.num === 0n ? null : roundScaled(ratio(a.num * b.den - b.num * a.den, b.num * a.den), 3);

function view(side: Side): SideView {
  const months = BigInt(side.months);
  return {
    pairs: ratio(side.pairs, months),
    revenue: ratio(side.revenue, months),
    ads: ratio(side.ads, months),
    ticket: divide(side.revenue, side.pairs),
    adsPerPair: divide(side.ads, side.pairs),
    adsShare: divide(side.ads, side.revenue),
    months: side.months,
  };
}

/**
 * Faturamento = pares × ticket. A variação do faturamento se divide, sem sobra, em:
 * volume = (P1 − P0) × T0 e ticket = (T1 − T0) × P1, ambos sobre o faturamento de base.
 * `null` quando a base não tem pares ou faturamento, ou falta a contagem de dias de um lado parcial.
 */
export function decompose(current: Side, base: Side): Decomposition | null {
  if (base.pairs === 0n || base.revenue === 0n) return null;
  const estimate = !current.full || !base.full;
  if (estimate && (!current.days || !base.days)) return null;
  const scale = (side: Side) => BigInt(estimate ? side.days! : side.months);
  const c = scale(current),
    b = scale(base);
  const comparable = (side: Side, divisor: bigint) => ({
    pairs: ratio(side.pairs, divisor),
    revenue: ratio(side.revenue, divisor),
    ads: ratio(side.ads, divisor),
  });
  const now = comparable(current, c),
    before = comparable(base, b);
  const revenue = change(now.revenue, before.revenue)!;
  const volumeEffect = change(now.pairs, before.pairs)!;
  const currentView = view(current),
    baseView = view(base);
  return {
    estimate,
    current: currentView,
    base: baseView,
    compared: { now, before },
    revenue,
    pairs: volumeEffect,
    ads: change(now.ads, before.ads),
    ticket: change(currentView.ticket, baseView.ticket),
    adsPerPair: change(currentView.adsPerPair, baseView.adsPerPair),
    adsShare: change(currentView.adsShare, baseView.adsShare),
    volumeEffect,
    // O que sobra é exatamente (T1 − T0) × P1 ÷ R0; a subtração mantém a soma fechada depois de arredondar.
    ticketEffect: revenue - volumeEffect,
  };
}
