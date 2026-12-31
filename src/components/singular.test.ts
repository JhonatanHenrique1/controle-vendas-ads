import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GENERAL, type Workspace } from "../domain/marketplace";
import { ClientComparison } from "./ClientComparison";
import { StoreConsolidated } from "./StoreConsolidated";
import { YearSummary } from "./YearSummary";

/** Dia 2 de novembro, com uma loja salva até o dia 1º: tudo aparece no singular. */
const today = { year: 2026, month: 11, day: 2 };
const base: Workspace = {
  schemaVersion: 4,
  clients: [{ id: "one", name: "Loja fictícia" }],
  limits: {},
  dailyRecords: [],
  marketplaces: [{ id: "a", clientId: "one", name: "Shopee", kind: "marketplace" }],
  records: [
    {
      clientId: "one",
      marketplaceId: "a",
      year: 2026,
      month: 11,
      pairsSold: 10,
      revenueCents: 100_000,
      adsSpendCents: 5_000,
      throughDay: 1,
    },
  ],
};

describe("singular com um cliente, um mês e um dia", () => {
  it("na comparação entre clientes", () => {
    const html = renderToStaticMarkup(
      createElement(ClientComparison, {
        base,
        stores: new Set(["a"]),
        range: { kind: "months", months: [today] },
        today,
      }),
    );
    expect(html).toContain("1 mês · 1 cliente<");
    expect(html).toContain("Parcial · 1 dia<");
  });

  it("no consolidado", () => {
    const html = renderToStaticMarkup(
      createElement(StoreConsolidated, { base, initialPeriod: today, today, onClose: () => {}, onClient: () => {} }),
    );
    expect(html).toContain("As médias diárias consolidadas usam 1 dia em comum.");
    expect(html).not.toMatch(/\b1 (dias|clientes|lojas|meses)/);
  });

  it("no resumo do ano", () => {
    const html = renderToStaticMarkup(
      createElement(YearSummary, {
        base,
        clientId: "one",
        clientName: "Loja fictícia",
        initialScope: GENERAL,
        initialPeriod: today,
        today,
        onReport: () => {},
        onClose: () => {},
      }),
    );
    expect(html).toContain(
      "Totais de 1 mês lançado, incluindo parciais. As médias diárias dividem os totais pelos dias informados nesse mês (1 dia).",
    );
  });
});
