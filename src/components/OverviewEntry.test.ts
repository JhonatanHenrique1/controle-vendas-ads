import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { limitKey, type Workspace } from "../domain/marketplace";
import { OverviewEntry } from "./OverviewEntry";

const period = { year: 2026, month: 11 };
const market = { id: "shopee", clientId: "alfa", name: "Shopee", kind: "marketplace" as const };
const render = (pairsSold: number, revenueCents: number, adsSpendCents: number, limit: number | null = 420) => {
  const base: Workspace = {
    schemaVersion: 4,
    clients: [{ id: "alfa", name: "Loja Alfa" }],
    marketplaces: [market],
    dailyRecords: [],
    records: [{ clientId: "alfa", marketplaceId: "shopee", ...period, pairsSold, revenueCents, adsSpendCents }],
    limits: limit === null ? {} : { [limitKey("alfa", period)]: limit },
  };
  return renderToStaticMarkup(
    createElement(OverviewEntry, {
      base,
      clientId: "alfa",
      markets: [market],
      period,
      periodGroups: [],
      onPeriodChange: () => {},
      onOpen: () => {},
      onQuickEntry: () => {},
    }),
  );
};

describe("lançar por marketplace", () => {
  it("canal com venda e sem Ads aparece como orgânico, em tom neutro", () => {
    const page = render(10, 100_000, 0);
    expect(page).toMatch(/<span class="market-row__budget">Sem gasto em Ads \(orgânico\)<\/span>/);
    expect(page).not.toContain("Dentro do teto");
    expect(render(10, 100_000, 0, null)).toContain("Sem gasto em Ads (orgânico)");
  });

  it("com gasto em Ads continua dizendo se passou do teto", () => {
    expect(render(10, 100_000, 4_000)).toMatch(/budget--within">Dentro do teto por par/);
    expect(render(10, 100_000, 5_000)).toMatch(/budget--over">Acima do teto por par/);
    expect(render(10, 100_000, 5_000, null)).not.toContain("market-row__budget");
  });

  it("sem venda não chama de orgânico", () => {
    expect(render(0, 0, 0)).not.toContain("orgânico");
  });
});
