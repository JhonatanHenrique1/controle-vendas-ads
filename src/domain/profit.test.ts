import { describe, expect, it } from "vitest";
import type { Workspace } from "./marketplace";
import { estimateProfit, sameMarket } from "./profit";

const DEC = { year: 2026, month: 12 };
const record = (marketplaceId: string, reais: number, ads: number) => ({
  clientId: "a",
  marketplaceId,
  ...DEC,
  pairsSold: 10,
  revenueCents: reais * 100,
  adsSpendCents: ads * 100,
});
const base: Workspace = {
  schemaVersion: 4,
  clients: [{ id: "a", name: "Loja" }],
  marketplaces: [
    ["s", "Shopee"],
    ["t", "TikTok Shop"],
    ["h", "Shein"],
  ].map(([id, name]) => ({ id: id!, clientId: "a", name: name!, kind: "marketplace" as const })),
  records: [record("s", 1000, 50), record("t", 2000, 0), record("h", 1000, 10)],
  limits: {},
  dailyRecords: [],
};

describe("lucro estimado", () => {
  it("liga o canal do Precificador ao marketplace", () => {
    expect(sameMarket("Mercado Livre (Clássico)", "Mercado Livre")).toBe(true);
    expect(sameMarket("TikTok Live", "TikTok Shop")).toBe(true);
    expect(sameMarket("Shopee", "Shein")).toBe(false);
  });
  it("margem média de cada marketplace sobre o faturamento, menos o Ads real", () => {
    const prices = [
      { channel: "Shopee", profitCents: 1000, baseCents: 10_000 },
      { channel: "Shopee", profitCents: 3000, baseCents: 10_000 },
      { channel: "TikTok Live", profitCents: 1000, baseCents: 10_000 },
    ];
    const result = estimateProfit(base, "a", DEC, prices)!;
    // Shopee: 20% de 1000 - 50 = 150. TikTok: 10% de 2000 = 200. Shein não tem preço: fica fora, com o Ads dela.
    expect(result).toMatchObject({ cents: 35_000n, lowCents: 25_000n, highCents: 45_000n, uncovered: ["Shein"] });
    expect(result.coverage).toEqual({ num: 300_000n, den: 400_000n });
    expect(result.markets.map(m => [m.name, m.prices, m.cents])).toEqual([
      ["Shopee", 2, 15_000n],
      ["TikTok Shop", 1, 20_000n],
    ]);
  });
  it("sem venda ou sem preço não há estimativa", () => {
    expect(estimateProfit(base, "a", DEC, [])).toBeNull();
    expect(
      estimateProfit(base, "a", { year: 2026, month: 1 }, [{ channel: "Shopee", profitCents: 1, baseCents: 2 }]),
    ).toBeNull();
  });
});

it("separa os anúncios sem preço e sem faturamento e ignora outros períodos e clientes", () => {
  const mixed = {
    ...base,
    records: [
      record("s", 1000, 50),
      record("t", 0, 25),
      record("h", 400, 40),
      { ...record("s", 100, 99), month: 11 },
      { ...record("s", 100, 77), clientId: "b" },
    ],
  };
  const result = estimateProfit(mixed, "a", DEC, [{ channel: "Shopee", profitCents: 20, baseCents: 100 }])!;
  expect(result).toMatchObject({
    cents: 15000n,
    revenueCents: 100000n,
    beforeAdsCents: 20000n,
    coveredAdsCents: 5000n,
    totalAdsCents: 11500n,
    afterAllAdsCents: 8500n,
    uncovered: ["Shein"],
  });
  expect(result.extraAds.map(a => a.noSales)).toEqual([true, false]);
});

it("preserva o arredondamento por canal no meio centavo e mostra prejuízo", () => {
  const samples = ["Shopee", "TikTok"].map(channel => ({ channel, profitCents: 1, baseCents: 200 }));
  const small = { ...base, records: [record("s", 1, 0), record("t", 1, 0), record("h", 0, 1)] };
  expect(estimateProfit(small, "a", DEC, samples)).toMatchObject({ cents: 2n, afterAllAdsCents: -98n });
});
