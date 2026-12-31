import type { StoreRange } from "./consolidated";
import { recordCutoff } from "./cutoff";
import { PERCENT_SCALE, type AdsLimit } from "./marketplace";
import { buildMonthView, computeVariation, type MetricChanges, type Variation } from "./metrics";
import { comparePeriods, periodKey, previousPeriod, samePeriod, type CalendarDay, type Period } from "./period";
import { buildMonthProjection } from "./projection";
import { ratio, type Ratio } from "./ratio";
import { findRecord, type MonthlyRecord } from "./record";
import { ticketPerPair } from "./ticket";

export type TrendBar = "revenue" | "pairs" | "ads" | "ticket";
/** O que a linha mostra: Ads por par, Ads em % do faturamento, Retorno s/ Ads, ticket médio ou nada. */
export type TrendLine = "perPair" | "share" | "roas" | "ticket" | "none";

/** Um mês comparado com outro. Se algum dos dois é parcial, vale o ritmo diário e `estimate` é verdadeiro. */
export type TrendChange = {
  readonly period: Period;
  readonly estimate: boolean;
  readonly changes: MetricChanges & { readonly ticket: Variation };
  /** Valores do outro mês nos mesmos dias deste; `null` quando os cortes não permitem a conta. */
  readonly base: Readonly<Record<TrendBar, Ratio | null>>;
  /** Lojas com lançamento em cada lado; `null` quando a contagem não foi informada. */
  readonly stores: { readonly current: number; readonly before: number } | null;
};

/** Um mês do gráfico de evolução: o que vendeu e quanto o Ads pesou. */
export type TrendMonth = {
  readonly period: Period;
  /** Mês sem lançamento: fica no eixo, sem barra nem ponto. */
  readonly missing: boolean;
  readonly revenueCents: number;
  readonly adsCents: number;
  readonly pairs: number;
  readonly partial: boolean;
  /** Mês já encerrado, mas lançado só até um dia, ou com lojas em datas de corte diferentes. */
  readonly incomplete: boolean;
  /** Fechamento do mês em andamento se o ritmo continuar. */
  readonly projection: {
    readonly revenue: Ratio;
    readonly pairs: Ratio;
    readonly ads: Ratio;
    /** Dias que os totais cobrem. */ readonly days: number;
  } | null;
  /** `null` sem lançamento no mês anterior ou no mesmo mês do ano anterior. */
  readonly versusPrevious: TrendChange | null;
  readonly versusYear: TrendChange | null;
};

const divided = (num: number, den: number): Ratio | null => (den > 0 ? ratio(num, den) : null);

/** Valor exato da barra; `null` sem lançamento ou quando a divisão não existe. */
export function barValue(month: TrendMonth, bar: TrendBar): Ratio | null {
  if (month.missing) return null;
  if (bar === "ticket") return divided(month.revenueCents, month.pairs);
  return ratio(bar === "revenue" ? month.revenueCents : bar === "pairs" ? month.pairs : month.adsCents);
}

/** Valor exato da linha; `null` sem lançamento, com a linha oculta ou quando a divisão não existe. */
export function lineValue(month: TrendMonth, line: TrendLine): Ratio | null {
  if (month.missing || line === "none") return null;
  if (line === "perPair") return divided(month.adsCents, month.pairs);
  if (line === "share") return divided(month.adsCents, month.revenueCents);
  if (line === "roas") return divided(month.revenueCents, month.adsCents);
  return divided(month.revenueCents, month.pairs);
}

/** Quantas lojas têm lançamento em cada mês. */
export function storesPerMonth(
  records: readonly (Period & { readonly marketplaceId: string })[],
): ReadonlyMap<string, number> {
  const stores = new Map<string, Set<string>>();
  for (const row of records) {
    const key = periodKey(row);
    stores.set(key, (stores.get(key) ?? new Set()).add(row.marketplaceId));
  }
  return new Map([...stores].map(([key, ids]) => [key, ids.size]));
}

/** Os `periods` pedidos, na mesma ordem. Nada é gravado: tudo sai dos totais salvos, em frações exatas. */
export function trendMonths(
  records: readonly MonthlyRecord[],
  periods: readonly Period[],
  today: CalendarDay,
  stores?: ReadonlyMap<string, number>,
): TrendMonth[] {
  const versus = (at: Period, before: Period): TrendChange | null => {
    const { record, previousRecord, variations, comparison } = buildMonthView(records, at, today, before);
    if (!record || !previousRecord || !variations) return null;
    const scaled = (value: number): Ratio | null => {
      if (comparison.kind === "full") return ratio(value);
      return comparison.days && comparison.previousDays
        ? ratio(BigInt(value) * BigInt(comparison.days), comparison.previousDays)
        : null;
    };
    return {
      period: before,
      estimate: comparison.kind === "proportional",
      base: {
        revenue: scaled(previousRecord.revenueCents),
        pairs: scaled(previousRecord.pairsSold),
        ads: scaled(previousRecord.adsSpendCents),
        ticket: divided(previousRecord.revenueCents, previousRecord.pairsSold),
      },
      changes: {
        ...variations,
        // Razão entre totais do mesmo recorte: não depende de quantos dias o mês teve.
        ticket: computeVariation(
          ticketPerPair(record.pairsSold, record.revenueCents),
          ticketPerPair(previousRecord.pairsSold, previousRecord.revenueCents),
        ),
      },
      stores: stores ? { current: stores.get(periodKey(at)) ?? 0, before: stores.get(periodKey(before)) ?? 0 } : null,
    };
  };
  return periods.map((at): TrendMonth => {
    const record = findRecord(records, at);
    const partial = samePeriod(at, today);
    if (!record)
      return {
        period: at,
        missing: true,
        revenueCents: 0,
        adsCents: 0,
        pairs: 0,
        partial,
        incomplete: false,
        projection: null,
        versusPrevious: null,
        versusYear: null,
      };
    const cutoff = recordCutoff(record, today);
    const month = partial ? buildMonthProjection(records, at, today) : null;
    const projected = month?.metrics;
    return {
      period: at,
      missing: false,
      revenueCents: record.revenueCents,
      adsCents: record.adsSpendCents,
      pairs: record.pairsSold,
      partial,
      incomplete: !partial && (cutoff.days === null || cutoff.kind === "incomplete"),
      projection: projected
        ? {
            revenue: projected.revenue.closing,
            pairs: projected.pairs.closing,
            ads: projected.ads.closing,
            days: month!.elapsedDays,
          }
        : null,
      versusPrevious: versus(at, previousPeriod(at)),
      versusYear: versus(at, { year: at.year - 1, month: at.month }),
    };
  });
}

/** Os últimos `count` meses de calendário até `period`, do mais antigo ao mais novo. */
function endingAt(period: Period, count: number): Period[] {
  const periods: Period[] = [];
  for (let at = period, i = 0; i < count; i++, at = previousPeriod(at)) periods.unshift(at);
  return periods;
}

export function revenueAdsTrend(
  records: readonly MonthlyRecord[],
  period: Period,
  today: CalendarDay,
  count = 12,
): TrendMonth[] {
  return trendMonths(records, endingAt(period, count), today);
}

/** Meses do gráfico no Consolidado: a janela escolhida ou, num mês só e em 30 dias, os 12 meses até `period`. */
export function trendPeriods(range: StoreRange, period: Period, today: CalendarDay): Period[] {
  if (range.kind === "days" || range.months.length < 2) return endingAt(period, 12);
  return range.months.filter(at => comparePeriods(at, today) <= 0);
}

/** O teto na unidade da curva: percentual para Ads %, centavos por par para Ads por par. */
export function ceilingFor(limit: AdsLimit | null | undefined, line: TrendLine): Ratio | null {
  if (limit === null || limit === undefined) return null;
  if (typeof limit === "number") return line === "perPair" ? ratio(limit) : null;
  return line === "share" ? ratio(limit.units, 100 * PERCENT_SCALE) : null;
}

/** Soma lançamentos de várias lojas por mês, do mais novo ao mais antigo, guardando as datas de corte. */
export function sumByMonth(records: readonly MonthlyRecord[]): MonthlyRecord[] {
  const months = new Map<string, { sum: MonthlyRecord; cuts: (number | null)[] }>();
  for (const { year, month, pairsSold, revenueCents, adsSpendCents, throughDay } of records) {
    const key = `${year}-${month}`;
    const found = months.get(key);
    months.set(key, {
      sum: {
        year,
        month,
        pairsSold: (found?.sum.pairsSold ?? 0) + pairsSold,
        revenueCents: (found?.sum.revenueCents ?? 0) + revenueCents,
        adsSpendCents: (found?.sum.adsSpendCents ?? 0) + adsSpendCents,
      },
      cuts: [...(found?.cuts ?? []), throughDay ?? null],
    });
  }
  return [...months.values()]
    .map(({ sum, cuts }): MonthlyRecord => {
      if (cuts.every(cut => cut === null)) return sum;
      return cuts.every(cut => cut === cuts[0]) ? { ...sum, throughDay: cuts[0]! } : { ...sum, partCutoffs: cuts };
    })
    .sort((a, b) => comparePeriods(b, a));
}
