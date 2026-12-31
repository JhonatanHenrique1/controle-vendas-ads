import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ProfitLine } from "./ProfitLine";
import type { Workspace } from "../domain/marketplace";

const period = { month: 12, year: 2026 };
const base: Workspace = {
  schemaVersion: 4,
  clients: [{ id: "a", name: "Teste" }],
  limits: {},
  dailyRecords: [],
  marketplaces: ["Shopee", "Shein", "TikTok"].map(name => ({ id: name, name, kind: "marketplace", clientId: "a" })),
  records: ["Shopee", "Shein", "TikTok"].map((marketplaceId, index) => ({
    ...period,
    marketplaceId,
    clientId: "a",
    pairsSold: index === 2 ? 0 : 10,
    revenueCents: [100000, 40000, 0][index]!,
    adsSpendCents: [5000, 4000, 2500][index]!,
  })),
};
const render = (priced: boolean) =>
  renderToStaticMarkup(
    createElement(ProfitLine, {
      base,
      period,
      clientId: "a",
      clientName: "Teste",
      linkedId: undefined,
      pricing: [
        { id: "cva:a", name: "Teste", samples: priced ? [{ channel: "Shopee", profitCents: 20, baseCents: 100 }] : [] },
      ],
    }),
  ).replace(/\u00a0/g, " ");

it("informa cobertura parcial e separa lucro coberto e resultado após todo o Ads", () => {
  const html = render(true);
  expect(html).toContain("71,4%");
  expect(html).toContain("margem média antes de Ads de 20,0%");
  expect(html).toContain("Lucro dos canais cobertos · ≈ R$ 150,00");
  expect(html).toContain("Ads de todos os canais · R$ 115,00");
  expect(html).toContain("Resultado após todo o Ads · ≈ R$ 85,00");
  expect(html).toContain("sem faturamento");
  expect(html).toContain("sem preço cadastrado");
});

it("não apresenta um prejuízo fictício quando não há nenhuma margem disponível", () => {
  expect(render(false)).toContain("sem preços para as vendas do mês");
  expect(render(false)).not.toContain("Resultado após todo o Ads");
});
