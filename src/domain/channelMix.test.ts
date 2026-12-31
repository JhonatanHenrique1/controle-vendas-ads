import { describe, expect, it } from "vitest";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { storeRange } from "./consolidated";
import { channelMix, clientChannels, familyChannels } from "./channelMix";

const base = sampleBase();
const november = storeRange("month", { year: 2026, month: 11 }, TODAY);
const december = storeRange("month", TODAY, TODAY);
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const number = (value: { num: bigint; den: bigint } | null) => (value ? Number(value.num) / Number(value.den) : 0);

describe("mix de canais", () => {
  it("um cliente: cada marketplace com sua parte do faturamento e do gasto em Ads", () => {
    const mix = channelMix(base, clientChannels(base, "alfa"), november, TODAY);
    expect(mix.map(row => row.name).sort()).toEqual(["Mercado Livre", "Shopee", "TikTok Shop"]);
    expect(sum(mix.map(row => number(row.revenueShare)))).toBeCloseTo(1, 9);
    expect(sum(mix.map(row => number(row.adsSpendShare)))).toBeCloseTo(1, 9);
    // Do maior faturamento para o menor.
    expect(mix.map(row => row.revenue)).toEqual(
      [...mix.map(row => row.revenue)].sort((a, b) => (b > a ? 1 : b < a ? -1 : 0)),
    );
    const [first] = mix;
    expect(first!.adsShare).toEqual({ num: first!.ads, den: first!.revenue });
    expect(first!.returnOnAds).toEqual({ num: first!.revenue, den: first!.ads });
  });

  it("a variação compara com o mês anterior; mês parcial usa o ritmo diário e avisa", () => {
    const full = channelMix(base, clientChannels(base, "alfa"), november, TODAY);
    expect(full.every(row => row.change?.available && !row.estimate)).toBe(true);
    const partial = channelMix(base, clientChannels(base, "alfa"), december, TODAY);
    expect(partial.every(row => row.change?.available && row.estimate)).toBe(true);
  });

  it("canal sem lançamento no período fica fora; sem mês anterior, sem variação", () => {
    // A Loja Beta não lançou o TikTok Shop em dezembro.
    expect(
      channelMix(base, clientChannels(base, "beta"), december, TODAY)
        .map(row => row.name)
        .sort(),
    ).toEqual(["Mercado Livre", "Shopee"]);
    const first = channelMix(
      base,
      clientChannels(base, "alfa"),
      storeRange("month", { year: 2025, month: 1 }, TODAY),
      TODAY,
    );
    expect(first.every(row => row.change === null)).toBe(true);
  });

  it("no consolidado, lojas de clientes diferentes somam por marketplace", () => {
    const all = new Set(base.marketplaces.map(market => market.id));
    const mix = channelMix(base, familyChannels(base, all), november, TODAY);
    expect(mix.map(row => row.name).sort()).toEqual(["Mercado Livre", "Shopee", "TikTok Shop"]);
    const shopee = base.records.filter(r => r.year === 2026 && r.month === 11 && r.marketplaceId.endsWith("-0"));
    expect(mix.find(row => row.name === "Shopee")!.revenue).toBe(BigInt(sum(shopee.map(r => r.revenueCents))));
    // Só as lojas escolhidas entram.
    expect(channelMix(base, familyChannels(base, new Set(["alfa-0"])), november, TODAY)).toHaveLength(1);
  });

  it("período sem nenhum lançamento devolve lista vazia", () => {
    expect(
      channelMix(base, clientChannels(base, "alfa"), storeRange("month", { year: 2020, month: 1 }, TODAY), TODAY),
    ).toEqual([]);
  });
});
