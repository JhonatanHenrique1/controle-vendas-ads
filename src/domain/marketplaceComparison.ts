import type { consolidateRange } from "./consolidated";
import type { Marketplace } from "./marketplace";
import { ratio, roundScaled, type Ratio } from "./ratio";

type Totals = { revenue: bigint; pairs: bigint; ads: bigint };
export type ComparisonColumn = Totals & {
  share: Ratio | null;
  ticket: Ratio | null;
  adsShare: Ratio | null;
  returnOnAds: Ratio | null;
};
type Group = { id: string; name: string; totals: Totals; variants: Map<string, { name: string; totals: Totals }> };
const zero = (): Totals => ({ revenue: 0n, pairs: 0n, ads: 0n });
const add = (target: Totals, next: Totals) => {
  target.revenue += next.revenue;
  target.pairs += next.pairs;
  target.ads += next.ads;
};

const groups = [
  ["shopee", "Shopee", /^shopee$/],
  ["mercado-livre", "Mercado Livre", /^(?:mercado livre|meli)(?: (?:classico|premium))?$/],
  ["tiktok", "TikTok", /^tiktok(?: (?:shop(?: live)?|live))?$/],
  ["shein", "Shein", /^shein$/],
] as const;

/** Modalidades com nome próprio: a coluna que tem uma só leva o nome dela, e não o da família. */
const modalities: Readonly<Record<string, string>> = {
  "tiktok shop": "TikTok Shop",
  "tiktok live": "TikTok Live",
  "tiktok shop live": "TikTok Shop Live",
  "mercado livre classico": "Mercado Livre Clássico",
  "mercado livre premium": "Mercado Livre Premium",
};
const columnName = (group: { name: string; variants: ReadonlyMap<string, unknown> }): string => {
  const [first, second] = group.variants.keys();
  return (second === undefined && first !== undefined && modalities[first]) || group.name;
};

function identify(market: Marketplace) {
  if (market.kind === "legacy")
    return { id: "legacy", name: "Não separado", variant: "legacy", variantName: "Não separado" };
  const normalized = market.name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const known = groups.find(([, , match]) => match.test(normalized));
  const variant = normalized === "meli" ? "mercado livre" : normalized.replace(/^meli /, "mercado livre ");
  return {
    id: known?.[0] ?? `custom:${normalized || market.name}`,
    name: known?.[1] ?? market.name,
    variant,
    variantName: market.name,
  };
}

function metrics(totals: Totals, overall: Totals): ComparisonColumn {
  const divide = (n: bigint, d: bigint) => (d === 0n ? null : ratio(n, d));
  const { revenue, pairs, ads } = totals;
  return {
    ...totals,
    share: divide(revenue, overall.revenue),
    ticket: divide(revenue, pairs),
    adsShare: divide(ads, revenue),
    returnOnAds: divide(revenue, ads),
  };
}

/** Usa as mesmas linhas já filtradas por loja e período que alimentam o Consolidado. */
export function compareMarketplaces(
  markets: readonly Marketplace[],
  rows: ReturnType<typeof consolidateRange>["rows"],
) {
  const found = new Map<string, Group>();
  const overall = zero();
  const byId = new Map(markets.map(market => [market.id, market]));
  for (const [storeId, row] of rows) {
    const market = byId.get(storeId);
    if (!market) continue;
    const { id, name, variant, variantName } = identify(market);
    const values = row.metrics;
    const integer = (value: typeof values.revenue) => (value.defined ? roundScaled(value.value, 0) : 0n);
    const totals = { revenue: integer(values.revenue), pairs: integer(values.pairs), ads: integer(values.ads) };
    const group = found.get(id) ?? { id, name, totals: zero(), variants: new Map() };
    const child = group.variants.get(variant) ?? { name: variantName, totals: zero() };
    add(child.totals, totals);
    add(group.totals, totals);
    add(overall, totals);
    group.variants.set(variant, child);
    found.set(id, group);
  }
  const order: readonly string[] = groups.map(([id]) => id);
  const rank = (id: string) =>
    order.includes(id) ? order.indexOf(id) : id === "legacy" ? order.length + 1 : order.length;
  return {
    total: metrics(overall, overall),
    groups: [...found.values()]
      .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name, "pt-BR"))
      .map(group => ({
        id: group.id,
        name: columnName(group),
        ...metrics(group.totals, overall),
        variants: [...group.variants]
          .map(([id, child]) => ({ id, name: child.name, ...metrics(child.totals, overall) }))
          .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
      })),
  };
}

/** As mesmas famílias e nomes de coluna do comparativo, com as lojas de cada uma. */
export function marketplaceFamilies(markets: readonly Marketplace[]): { id: string; name: string; stores: string[] }[] {
  const found = new Map<string, { id: string; name: string; variants: Map<string, true>; stores: string[] }>();
  for (const market of markets) {
    const { id, name, variant } = identify(market);
    const family = found.get(id) ?? { id, name, variants: new Map<string, true>(), stores: [] as string[] };
    family.variants.set(variant, true);
    family.stores.push(market.id);
    found.set(id, family);
  }
  return [...found.values()].map(family => ({ id: family.id, name: columnName(family), stores: family.stores }));
}
