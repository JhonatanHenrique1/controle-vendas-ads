import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { channelMix, clientChannels, type ChannelMixRow } from "../domain/channelMix";
import { storeRange } from "../domain/consolidated";
import { ratio } from "../domain/ratio";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { ChannelMixChart, heavyOnAds } from "./ChannelMixChart";

const base = sampleBase();
const rows = channelMix(base, clientChannels(base, "alfa"), storeRange("month", TODAY, TODAY), TODAY);
const html = (list: readonly ChannelMixRow[]) =>
  renderToStaticMarkup(
    createElement(ChannelMixChart, { rows: list, comparison: "vs mês anterior", scopeName: "Loja Alfa" }),
  );

describe("mix de canais na tela", () => {
  it("uma linha por canal com as duas barras, Ads %, retorno e variação estimada do mês parcial", () => {
    const page = html(rows);
    expect(page.match(/<tr title=/g)).toHaveLength(3);
    expect(page.match(/channel-mix__fill--revenue/g)).toHaveLength(3);
    expect(page.match(/channel-mix__fill--ads/g)).toHaveLength(3);
    expect(page).toContain("Faturamento vs mês anterior");
    expect(page).toMatch(
      /variation variation--(favorable|unfavorable)" title="Média por dia: \([^"]+ = [+-][\d,]+%">[▲▼] ≈ /,
    );
  });

  it("com um canal só não há o que comparar", () => {
    expect(html(rows.slice(0, 1))).toBe("");
  });

  it("marca o canal que leva mais de 5 pontos a mais do Ads do que do faturamento", () => {
    const row = { ...rows[0]!, revenueShare: ratio(30, 100), adsSpendShare: ratio(36, 100) };
    expect(heavyOnAds(row)).toBe(true);
    expect(heavyOnAds({ ...row, adsSpendShare: ratio(35, 100) })).toBe(false);
    expect(heavyOnAds({ ...row, adsSpendShare: null })).toBe(false);
    expect(html([row, rows[1]!])).toContain("Pesa mais no Ads");
  });
});
