import { savedRecord, type Workspace } from "./marketplace";
import type { Period } from "./period";
import { ratio, roundScaled, sumRatios, type Ratio } from "./ratio";

/** Um preço do Precificador: lucro antes dos anúncios e valor sobre o qual a margem é calculada. */
export type PriceSample = { readonly channel: string; readonly profitCents: number; readonly baseCents: number };

export type ProfitEstimate = {
  readonly cents: bigint;
  readonly revenueCents: bigint;
  readonly beforeAdsCents: bigint;
  readonly coveredAdsCents: bigint;
  readonly totalAdsCents: bigint;
  readonly afterAllAdsCents: bigint;
  readonly extraAds: readonly { name: string; cents: bigint; noSales: boolean }[];
  /** Com a menor e com a maior margem cadastrada em cada marketplace. */
  readonly lowCents: bigint;
  readonly highCents: bigint;
  readonly markets: readonly { name: string; prices: number; margin: Ratio; adsCents: number; cents: bigint }[];
  /** Marketplaces com venda e sem preço: ficam fora da conta, com o Ads deles. */
  readonly uncovered: readonly string[];
  /** Parte do faturamento que entrou na conta. */
  readonly coverage: Ratio;
};

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** "TikTok Live" e "TikTok Shop" vendem no mesmo marketplace; Clássico e Premium também. */
export function sameMarket(channel: string, marketplace: string): boolean {
  const family = (name: string) =>
    ["tiktok", "mercado livre", "shopee", "shein"].find(item => plain(name).includes(item)) ?? plain(name);
  return family(channel) === family(marketplace);
}

export const sameName = (a: string, b: string): boolean => plain(a) === plain(b);

/**
 * Faturamento de cada marketplace × margem média dos preços cadastrados, menos o Ads realmente gasto.
 * As vendas não são separadas por produto: a média é simples, e o intervalo mostra o quanto ela pode errar.
 */
export function estimateProfit(
  base: Workspace,
  clientId: string,
  period: Period,
  prices: readonly PriceSample[],
): ProfitEstimate | null {
  const monthly = base.marketplaces.flatMap(market => {
    const record = market.clientId === clientId ? savedRecord(base, clientId, market.id, period) : null;
    return record ? [{ name: market.name, record }] : [];
  });
  const extraAds: { name: string; cents: bigint; noSales: boolean }[] = [];
  let low = 0n;
  let high = 0n;
  let covered = 0n;
  const uncovered: string[] = [];
  const markets: ProfitEstimate["markets"][number][] = [];
  for (const { name, record } of monthly) {
    if (record.revenueCents === 0) {
      if (record.adsSpendCents > 0) extraAds.push({ name, cents: BigInt(record.adsSpendCents), noSales: true });
      continue;
    }
    const margins = prices
      .filter(price => price.baseCents > 0 && sameMarket(price.channel, name))
      .map(price => ratio(price.profitCents, price.baseCents))
      .sort((a, b) => Number(a.num * b.den - b.num * a.den));
    if (margins.length === 0) {
      uncovered.push(name);
      if (record.adsSpendCents > 0) extraAds.push({ name, cents: BigInt(record.adsSpendCents), noSales: false });
      continue;
    }
    const total = sumRatios(margins);
    const margin = ratio(total.num, total.den * BigInt(margins.length));
    const result = (rate: Ratio) =>
      roundScaled(ratio(BigInt(record.revenueCents) * rate.num, rate.den), 0) - BigInt(record.adsSpendCents);
    markets.push({ name, prices: margins.length, margin, adsCents: record.adsSpendCents, cents: result(margin) });
    low += result(margins[0]!);
    high += result(margins.at(-1)!);
    covered += BigInt(record.revenueCents);
  }
  if (markets.length === 0) return null;
  const cents = markets.reduce((sum, market) => sum + market.cents, 0n);
  const coveredAdsCents = markets.reduce((sum, market) => sum + BigInt(market.adsCents), 0n);
  const additional = extraAds.reduce((sum, ad) => sum + ad.cents, 0n);
  return {
    cents,
    revenueCents: covered,
    beforeAdsCents: cents + coveredAdsCents,
    coveredAdsCents,
    totalAdsCents: coveredAdsCents + additional,
    afterAllAdsCents: cents - additional,
    extraAds,
    lowCents: low,
    highCents: high,
    markets,
    uncovered,
    coverage: ratio(
      covered,
      monthly.reduce((sum, { record }) => sum + BigInt(record.revenueCents), 0n),
    ),
  };
}
