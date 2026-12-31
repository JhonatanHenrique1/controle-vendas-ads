import { compareStoreTotals, consolidateRange, previousStoreRange, type StoreRange, type Totals } from "./consolidated";
import { marketplaceName, type Workspace } from "./marketplace";
import { marketplaceFamilies } from "./marketplaceComparison";
import type { Variation } from "./metrics";
import type { CalendarDay } from "./period";
import { ratio, roundScaled, type Ratio } from "./ratio";

/** Um canal do mix: uma loja do cliente ou uma família de marketplace no consolidado. */
export type Channel = { readonly id: string; readonly name: string; readonly stores: readonly string[] };

export type ChannelMixRow = {
  readonly id: string;
  readonly name: string;
  readonly revenue: bigint;
  readonly ads: bigint;
  /** Parte do faturamento total que vem deste canal. */
  readonly revenueShare: Ratio | null;
  /** Parte do gasto total em Ads que vai para este canal. */
  readonly adsSpendShare: Ratio | null;
  /** Ads ÷ faturamento do próprio canal. */
  readonly adsShare: Ratio | null;
  readonly returnOnAds: Ratio | null;
  /** Faturamento contra o período anterior; `null` sem base comparável. */
  readonly change: Variation | null;
  /** Período parcial: a variação compara o ritmo diário. */
  readonly estimate: boolean;
  /** Os dois lados de que saiu a variação. */
  readonly sides: { readonly current: Totals; readonly previous: Totals | null };
};

/** Os marketplaces de um cliente, um canal cada. */
export function clientChannels(base: Workspace, clientId: string): Channel[] {
  return base.marketplaces
    .filter(market => market.clientId === clientId)
    .map(market => ({ id: market.id, name: marketplaceName(market), stores: [market.id] }));
}

/** As lojas escolhidas, somadas por marketplace (Shopee de todos os clientes, etc.). */
export function familyChannels(base: Workspace, stores: ReadonlySet<string>): Channel[] {
  return marketplaceFamilies(base.marketplaces.filter(market => stores.has(market.id)));
}

const divide = (num: bigint, den: bigint): Ratio | null => (den === 0n ? null : ratio(num, den));

/**
 * Qual canal sustenta o faturamento e qual consome o Ads. Usa as mesmas somas e a mesma regra
 * de comparação do Consolidado; canais sem lançamento no período ficam fora.
 */
export function channelMix(
  base: Workspace,
  channels: readonly Channel[],
  range: StoreRange,
  today: CalendarDay,
): ChannelMixRow[] {
  const before = previousStoreRange(range);
  const found = channels.flatMap(channel => {
    const stores = new Set(channel.stores);
    const current = consolidateRange(base, stores, range, today);
    if (!current.combined) return [];
    const { revenue, ads } = current.combined.metrics;
    const previous = consolidateRange(base, stores, before, today).combined;
    const trend = compareStoreTotals(current.combined, previous);
    const change = trend?.changes.revenue ?? null;
    return [
      {
        channel,
        revenue: revenue.defined ? roundScaled(revenue.value, 0) : 0n,
        ads: ads.defined ? roundScaled(ads.value, 0) : 0n,
        change: change?.available ? change : null,
        estimate: trend?.estimate ?? false,
        sides: { current: current.combined, previous },
      },
    ];
  });
  const totalRevenue = found.reduce((sum, row) => sum + row.revenue, 0n);
  const totalAds = found.reduce((sum, row) => sum + row.ads, 0n);
  return found
    .map(({ channel, revenue, ads, change, estimate, sides }): ChannelMixRow => ({
      id: channel.id,
      name: channel.name,
      revenue,
      ads,
      revenueShare: divide(revenue, totalRevenue),
      adsSpendShare: divide(ads, totalAds),
      adsShare: divide(ads, revenue),
      returnOnAds: divide(revenue, ads),
      change,
      estimate,
      sides,
    }))
    .sort((a, b) => (b.revenue > a.revenue ? 1 : b.revenue < a.revenue ? -1 : a.name.localeCompare(b.name, "pt-BR")));
}
