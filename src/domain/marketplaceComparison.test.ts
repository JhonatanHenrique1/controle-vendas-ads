import { describe, expect, it } from "vitest";
import { consolidateRange, storeGroups, type StoreRange } from "./consolidated";
import { compareMarketplaces } from "./marketplaceComparison";
import type { Workspace } from "./marketplace";
import { ratio } from "./ratio";

const period = { year: 2026, month: 12 };
const today = { ...period, day: 18 };
const names = [
  "Mercado Livre (Clássico)",
  "Mercado Livre Premium",
  "Meli Clássico",
  "TikTok Shop",
  "TikTok Live",
  "Shopee",
  "Shein",
  "Loja física",
  "Loja Física",
];
const base: Workspace = {
  schemaVersion: 4,
  limits: {},
  dailyRecords: [],
  clients: [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ],
  marketplaces: names.map((name, index) => ({
    id: String(index),
    name,
    clientId: index % 2 ? "a" : "b",
    kind: "marketplace",
  })),
  records: names.map((_, index) => ({
    ...period,
    marketplaceId: String(index),
    clientId: index % 2 ? "a" : "b",
    pairsSold: index === 0 ? 10 : index === 1 ? 1 : 0,
    revenueCents: index === 0 ? 100000 : index === 1 ? 40000 : 0,
    adsSpendCents: index === 0 ? 10000 : index === 1 ? 10000 : index === 6 ? 500 : 0,
    ...(index === 0 ? { throughDay: 15 } : {}),
  })),
};
const month: StoreRange = { kind: "months", months: [period] };
function compare(ids: readonly string[], range = month, workspace = base) {
  const consolidated = consolidateRange(workspace, new Set(ids), range, today);
  return { consolidated, comparison: compareMarketplaces(workspace.marketplaces, consolidated.rows) };
}

describe("comparativo por marketplace", () => {
  it("agrupa clientes e modalidades e calcula razões sobre os totais", () => {
    const { comparison, consolidated } = compare(base.marketplaces.map(m => m.id));
    expect(comparison.groups.map(group => group.name)).toEqual([
      "Shopee",
      "Mercado Livre",
      "TikTok",
      "Shein",
      "Loja física",
    ]);
    const [, ml, tiktok, shein] = comparison.groups;
    expect(ml).toMatchObject({
      revenue: 140000n,
      pairs: 11n,
      share: ratio(140000, 140000),
      ticket: ratio(140000, 11),
      adsShare: ratio(20000, 140000),
      returnOnAds: ratio(140000, 20000),
    });
    expect(ml!.variants.map(v => v.name)).toEqual(["Mercado Livre (Clássico)", "Mercado Livre Premium"]);
    expect(tiktok!.variants.map(v => v.name)).toEqual(["TikTok Live", "TikTok Shop"]);
    expect(shein).toMatchObject({ ticket: null, adsShare: null, returnOnAds: ratio(0, 500) });
    expect(consolidated.totals?.revenue).toEqual({ defined: true, value: ratio(comparison.total.revenue) });
    expect(consolidated.totals?.ads).toEqual({ defined: true, value: ratio(comparison.total.ads) });
    expect(consolidated.totals?.pairs).toEqual({ defined: true, value: ratio(comparison.total.pairs) });
    expect(consolidated.totals?.roas).toEqual({ defined: true, value: comparison.total.returnOnAds });
  });

  it("coluna com uma só modalidade leva o nome dela; a que soma modalidades leva o da família", () => {
    const names = (ids: readonly string[]) => compare(ids).comparison.groups.map(group => group.name);
    expect(names(["3"])).toEqual(["TikTok Shop"]);
    expect(names(["4"])).toEqual(["TikTok Live"]);
    expect(names(["3", "4"])).toEqual(["TikTok"]);
    expect(names(["0", "2"])).toEqual(["Mercado Livre Clássico"]); // dois clientes, a mesma modalidade
    expect(names(["1"])).toEqual(["Mercado Livre Premium"]);
    expect(names(["0", "1"])).toEqual(["Mercado Livre"]);
    // O nome vem da modalidade reconhecida, não da grafia de cada cliente; fora dela nada muda.
    const only = (name: string) => {
      const workspace: Workspace = {
        ...base,
        marketplaces: [{ id: "x", name, clientId: "a", kind: "marketplace" }],
        records: [{ ...period, marketplaceId: "x", clientId: "a", pairsSold: 1, revenueCents: 100, adsSpendCents: 0 }],
      };
      return compare(["x"], month, workspace).comparison.groups.map(group => group.name);
    };
    expect(only("tiktok shop")).toEqual(["TikTok Shop"]);
    expect(only("TikTok Shop Live")).toEqual(["TikTok Shop Live"]);
    expect(only("TikTok")).toEqual(["TikTok"]);
    expect(only("Meli")).toEqual(["Mercado Livre"]);
    expect(only("Tik Tok da Ana")).toEqual(["Tik Tok da Ana"]);
  });

  it("respeita os clientes filtrados, mês sem lançamentos e denominadores zerados", () => {
    expect(compare(["1"]).comparison.total).toMatchObject({
      share: ratio(40000, 40000),
      ticket: ratio(40000),
      adsShare: ratio(10000, 40000),
    });
    expect(compare(["5"]).comparison.total).toMatchObject({
      share: null,
      ticket: null,
      adsShare: null,
      returnOnAds: null,
    });
    expect(compare(["0"], { kind: "months", months: [{ ...period, month: 11 }] }).comparison.groups).toEqual([]);
    expect(compare([]).comparison.groups).toEqual([]);
  });

  it("usa os diários da janela selecionada e inclui Não separado com apenas dados diários", () => {
    const workspace: Workspace = {
      ...base,
      marketplaces: [...base.marketplaces, { id: "old", name: "Não separado", clientId: "b", kind: "legacy" }],
      dailyRecords: [
        {
          date: "2026-12-17",
          clientId: "b",
          marketplaceId: "old",
          pairsSold: 2,
          revenueCents: 1000,
          adsSpendCents: 20,
        },
        { date: "2026-12-15", clientId: "a", marketplaceId: "1", pairsSold: 3, revenueCents: 500, adsSpendCents: 10 },
      ],
    };
    expect(
      storeGroups(workspace)
        .find(c => c.id === "b")
        ?.stores.some(m => m.id === "old"),
    ).toBe(true);
    const { comparison } = compare(["old", "1"], { kind: "days", start: "2026-12-16", end: "2026-12-18" }, workspace);
    expect(comparison.groups.map(g => g.name)).toEqual(["Não separado"]);
    expect(comparison.total).toMatchObject({ pairs: 2n, revenue: 1000n, ads: 20n, returnOnAds: ratio(1000, 20) });
  });
});
