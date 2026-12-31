import type { Client, ClientRecord } from "./client";
import { recordCutoff } from "./cutoff";
import { comparePeriods, countedDays, daysInMonth, samePeriod, type CalendarDay, type Period } from "./period";
import { floorRatio, ratio, sumRatios, type Ratio } from "./ratio";
import { MAX_CENTS, type MonthlyRecord } from "./record";
import type { DailyRecord } from "./weekly";

export const GENERAL = "geral";
export type Marketplace = { id: string; clientId: string; name: string; kind: "legacy" | "marketplace" };

/** Nome de apresentação; mantém a identidade e os totais das bases anteriores. */
export function marketplaceName(marketplace: Marketplace | undefined): string {
  return marketplace?.kind === "legacy" ? "Lançamentos anteriores" : (marketplace?.name ?? "Marketplace");
}
export type MarketRecord = ClientRecord & { marketplaceId: string };
/** Tetos antigos continuam em centavos por par. Percentuais usam quatro casas decimais. */
export const PERCENT_SCALE = 10_000;
export type AdsLimit = number | { mode: "percent"; units: number };

export function isAdsLimit(value: unknown): value is AdsLimit {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const { mode, units } = value as { mode?: unknown; units?: unknown };
  return (
    mode === "percent" &&
    typeof units === "number" &&
    Number.isInteger(units) &&
    units >= 0 &&
    units <= 100 * PERCENT_SCALE
  );
}

export function capFor(record: MonthlyRecord, limit: AdsLimit): Ratio {
  return typeof limit === "number"
    ? ratio(BigInt(record.pairsSold) * BigInt(limit))
    : ratio(BigInt(record.revenueCents) * BigInt(limit.units), BigInt(100 * PERCENT_SCALE));
}

export function sameAdsLimit(a: AdsLimit | null | undefined, b: AdsLimit | null | undefined): boolean {
  return a === b || (typeof a === "object" && a !== null && typeof b === "object" && b !== null && a.units === b.units);
}

export type Workspace = {
  schemaVersion: 4 | 5 | 6;
  clients: Client[];
  marketplaces: Marketplace[];
  records: MarketRecord[];
  limits: Record<string, AdsLimit>;
  dailyRecords: DailyRecord[];
  /** Meta de faturamento por cliente e mês, em centavos. Ausente enquanto nenhuma foi definida. */
  goals?: Record<string, number>;
  /** ID de Vendas e Ads → ID histórico de preços. Ausente antes da revisão. */
  pricingLinks?: Record<string, string>;
};

export function savedRecord(
  base: Workspace,
  clientId: string | null,
  marketplaceId: string,
  period: Period,
): MarketRecord | null {
  return (
    base.records.find(r => r.clientId === clientId && r.marketplaceId === marketplaceId && samePeriod(r, period)) ??
    null
  );
}

export function limitKey(clientId: string, period: Period, marketId = GENERAL): string {
  return JSON.stringify([clientId, period.year, period.month, marketId]);
}

export function effectiveLimit(base: Workspace, clientId: string, period: Period, marketId: string): AdsLimit | null {
  return base.limits[limitKey(clientId, period, marketId)] ?? base.limits[limitKey(clientId, period)] ?? null;
}

export function scopedRecords(base: Workspace, clientId: string, marketId: string): MonthlyRecord[] {
  const scoped = base.records.filter(
    r => r.clientId === clientId && (marketId === GENERAL || r.marketplaceId === marketId),
  );
  if (marketId !== GENERAL) return [...scoped].sort((a, b) => comparePeriods(b, a));
  const months = new Map<
    string,
    { sum: MonthlyRecord; cut: number | undefined; mixed: boolean; parts: (number | null)[] }
  >();
  for (const record of scoped) {
    const key = `${record.year}-${record.month}`;
    const entry = months.get(key);
    if (!entry) {
      months.set(key, {
        sum: {
          year: record.year,
          month: record.month,
          pairsSold: record.pairsSold,
          revenueCents: record.revenueCents,
          adsSpendCents: record.adsSpendCents,
        },
        cut: record.throughDay,
        mixed: false,
        parts: [record.throughDay ?? null],
      });
      continue;
    }
    const sum = entry.sum;
    entry.sum = {
      ...sum,
      pairsSold: sum.pairsSold + record.pairsSold,
      revenueCents: sum.revenueCents + record.revenueCents,
      adsSpendCents: sum.adsSpendCents + record.adsSpendCents,
    };
    entry.parts.push(record.throughDay ?? null);
    entry.mixed ||= entry.cut !== record.throughDay;
  }
  // Mesma data em todos os canais: a soma herda a data. Datas diferentes: guarda a de cada canal
  // e `recordCutoff` decide se os dias efetivos coincidem (ex.: sem data e "até ontem").
  return [...months.values()]
    .map(({ sum, cut, mixed, parts }): MonthlyRecord =>
      mixed ? { ...sum, partCutoffs: parts } : cut === undefined ? sum : { ...sum, throughDay: cut },
    )
    .sort((a, b) => comparePeriods(b, a));
}

export type Budget =
  | { kind: "empty" }
  | { kind: "missingLimit"; names: string[] }
  | {
      kind: "ready";
      capSoFar: bigint;
      consumption: Ratio | null;
      balanceNow: bigint;
      spent: bigint;
      projectedCap: bigint | null;
      remainingMonth: bigint | null;
      remainingDaily: bigint | null;
      forecastOverrun: bigint | null;
      remainingDays: number;
      marketCount: number;
      /** stale: algum canal salvo antes de ontem; assumed: algum canal sem data de corte. */
      cutoffNote: "stale" | "assumed" | "ahead" | null;
    };

/** Teto é uma restrição informada pelo usuário, nunca uma recomendação de gasto. */
export function budgetFor(
  base: Workspace,
  clientId: string,
  marketId: string,
  period: Period,
  today: CalendarDay,
): Budget {
  const records = base.records.filter(
    r => r.clientId === clientId && samePeriod(r, period) && (marketId === GENERAL || r.marketplaceId === marketId),
  );
  if (records.length === 0) return { kind: "empty" };
  const missing = records.filter(r => effectiveLimit(base, clientId, period, r.marketplaceId) === null);
  if (missing.length)
    return {
      kind: "missingLimit",
      names: missing.map(r => marketplaceName(base.marketplaces.find(m => m.id === r.marketplaceId))),
    };
  const caps = records.map(r => capFor(r, effectiveLimit(base, clientId, period, r.marketplaceId)!));
  const actualCap = sumRatios(caps);
  const capSoFar = floorRatio(actualCap);
  const spent = records.reduce((sum, r) => sum + BigInt(r.adsSpendCents), 0n);
  const cutoffs = records.map(r => recordCutoff(r, today));
  const current = samePeriod(period, today);
  const days = BigInt(daysInMonth(period));
  const remainingDays = current ? daysInMonth(period) - countedDays(period, today) : 0;
  // Cada canal é projetado pela própria data de corte; a soma é exata e só então arredonda para
  // baixo no centavo. Nunca arredonda pares projetados antes de multiplicar.
  const canProject = current && cutoffs.every(c => (c.days ?? 0) > 0);
  const project = (values: Ratio[]) =>
    floorRatio(sumRatios(values.map((v, i) => ratio(v.num * days, v.den * BigInt(cutoffs[i]!.days!)))));
  const projectedCap = canProject ? project(caps) : null;
  const projectedAds = canProject ? project(records.map(r => ratio(r.adsSpendCents))) : null;
  const remainingMonth = projectedCap === null ? null : projectedCap > spent ? projectedCap - spent : 0n;
  const remainingDaily = remainingMonth === null || remainingDays === 0 ? null : remainingMonth / BigInt(remainingDays);
  const cutoffNote = cutoffs.some(c => c.kind === "ahead")
    ? "ahead"
    : cutoffs.some(c => c.kind === "stale")
      ? "stale"
      : current && cutoffs.some(c => c.kind === "assumed")
        ? "assumed"
        : null;
  return {
    kind: "ready",
    capSoFar,
    consumption: actualCap.num === 0n ? null : ratio(spent * actualCap.den, actualCap.num),
    balanceNow: capSoFar - spent,
    spent,
    projectedCap,
    remainingMonth,
    remainingDaily,
    remainingDays,
    marketCount: records.length,
    forecastOverrun:
      projectedAds === null || projectedCap === null
        ? null
        : projectedAds > projectedCap
          ? projectedAds - projectedCap
          : 0n,
    cutoffNote,
  };
}
