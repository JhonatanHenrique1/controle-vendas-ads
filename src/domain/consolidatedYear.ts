import { ratio, sumRatios, type Ratio } from "./ratio";
import { consolidateRange } from "./consolidated";
import { recordCutoff } from "./cutoff";
import type { Workspace, MarketRecord } from "./marketplace";
import { daysInMonth, type CalendarDay } from "./period";

/** Somente pares loja/mês existentes nos dois anos; nunca inventa mês ausente. */
export function comparableYear(base: Workspace, stores: ReadonlySet<string>, year: number, today: CalendarDay) {
  const current: MarketRecord[] = [],
    previous: MarketRecord[] = [];
  const index = new Map(base.records.map(r => [`${r.marketplaceId}/${r.year}/${r.month}`, r]));
  const exact = new Map<MarketRecord, { pairs: Ratio; revenue: Ratio; ads: Ratio }>();
  let estimated = false;
  for (const row of base.records) {
    if (row.year !== year || !stores.has(row.marketplaceId)) continue;
    const prior = index.get(`${row.marketplaceId}/${year - 1}/${row.month}`);
    if (!prior) continue;
    const days = recordCutoff(row, today).days,
      priorDays = recordCutoff(prior, today).days;
    if (!days || !priorDays) continue;
    const partial = days < daysInMonth(row) || priorDays < daysInMonth(prior);
    const cut = partial ? Math.min(days, priorDays) : null;
    const scale = (r: MarketRecord, divisor: number): MarketRecord => {
      const factor = cut ?? divisor;
      const values = {
        pairs: ratio(BigInt(r.pairsSold) * BigInt(factor), divisor),
        revenue: ratio(BigInt(r.revenueCents) * BigInt(factor), divisor),
        ads: ratio(BigInt(r.adsSpendCents) * BigInt(factor), divisor),
      };
      if (cut === null) {
        exact.set(r, values);
        return r;
      }
      const scaled = (v: number) => Number((BigInt(v) * BigInt(cut) * 2n + BigInt(divisor)) / (2n * BigInt(divisor)));
      const result = {
        ...r,
        throughDay: cut,
        pairsSold: scaled(r.pairsSold),
        revenueCents: scaled(r.revenueCents),
        adsSpendCents: scaled(r.adsSpendCents),
      };
      exact.set(result, values);
      return result;
    };
    current.push(scale(row, days));
    previous.push(scale(prior, priorDays));
    estimated ||= partial;
  }
  const summarize = (records: MarketRecord[], y: number) => {
    const result = consolidateRange(
      { ...base, records },
      stores,
      { kind: "months", months: Array.from({ length: 12 }, (_, i) => ({ year: y, month: i + 1 })) },
      today,
    );
    if (!result.totals) return result;
    const sum = (key: "pairs" | "revenue" | "ads") => sumRatios(records.map(r => exact.get(r)![key]));
    const pairs = sum("pairs"),
      revenue = sum("revenue"),
      ads = sum("ads");
    const val = (value: Ratio) => ({ defined: true as const, value });
    const divide = (a: Ratio, b: Ratio) => ratio(a.num * b.den, a.den * b.num);
    const totals = {
      ...result.totals,
      pairs: val(pairs),
      revenue: val(revenue),
      ads: val(ads),
      roas: ads.num > 0n ? val(divide(revenue, ads)) : result.totals.roas,
      adsPerPair: pairs.num > 0n ? val(divide(ads, pairs)) : result.totals.adsPerPair,
    };
    if (result.commonDays) {
      totals.avgPerDay = val(ratio(pairs.num, pairs.den * BigInt(result.commonDays)));
      totals.revenuePerDay = val(ratio(revenue.num, revenue.den * BigInt(result.commonDays)));
      totals.adsPerDay = val(ratio(ads.num, ads.den * BigInt(result.commonDays)));
    } else {
      const perStore = new Map<string, MarketRecord[]>();
      for (const r of records) perStore.set(r.marketplaceId, [...(perStore.get(r.marketplaceId) ?? []), r]);
      for (const [key, daily] of [
        ["pairs", "avgPerDay"],
        ["revenue", "revenuePerDay"],
        ["ads", "adsPerDay"],
      ] as const) {
        const values: Ratio[] = [];
        for (const entries of perStore.values()) {
          const days = entries.reduce((n, r) => n + (recordCutoff(r, today).days ?? 0), 0);
          const total = sumRatios(entries.map(r => exact.get(r)![key]));
          if (days) values.push(ratio(total.num, total.den * BigInt(days)));
        }
        totals[daily] = values.length ? val(sumRatios(values)) : { defined: false, reason: "noDays" };
      }
    }
    return { ...result, totals };
  };
  return { year, estimated, current: summarize(current, year), previous: summarize(previous, year - 1) };
}
