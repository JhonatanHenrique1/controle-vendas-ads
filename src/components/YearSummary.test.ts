import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GENERAL, type Workspace } from "../domain/marketplace";
import { openingPeriod } from "../domain/openingPeriod";
import { EmptyYear, YearSummary } from "./YearSummary";

const record = (marketplaceId: string, year: number, month: number) => ({
  clientId: "one",
  marketplaceId,
  year,
  month,
  pairsSold: 10,
  revenueCents: 100_000,
  adsSpendCents: 5_000,
});
const base: Workspace = {
  schemaVersion: 4,
  clients: [{ id: "one", name: "Loja fictícia" }],
  limits: {},
  dailyRecords: [],
  marketplaces: [
    { id: "a", clientId: "one", name: "Shopee", kind: "marketplace" },
    { id: "b", clientId: "one", name: "Mercado Livre", kind: "marketplace" },
    { id: "c", clientId: "one", name: "TikTok Shop", kind: "marketplace" },
  ],
  records: [record("a", 2026, 12), record("a", 2025, 3), record("b", 2025, 6)],
};
const render = (props: Partial<ComponentProps<typeof YearSummary>> = {}) =>
  renderToStaticMarkup(
    createElement(YearSummary, {
      base,
      clientId: "one",
      clientName: "Loja fictícia",
      initialScope: GENERAL,
      initialPeriod: { year: 2026, month: 12 },
      today: { year: 2027, month: 1, day: 4 },
      onReport: () => {},
      onClose: () => {},
      ...props,
    }),
  );

describe("ano em que o resumo abre", () => {
  it("é o do mês aberto, mesmo em janeiro do ano seguinte", () => {
    const html = render();
    expect(html).toContain("Resumo de 2026");
    expect(html).toContain("<strong>Dezembro · R$");
    expect(html).toContain('<option value="2027">2027</option>');
    expect(html).not.toContain("Sem lançamentos em");
  });

  it("respeita um mês antigo que esteja aberto", () => {
    expect(render({ initialPeriod: { year: 2025, month: 3 } })).toContain("Resumo de 2025");
  });

  it("sem lançamento no ano do mês aberto, vai para o mais recente do filtro", () => {
    expect(render({ initialPeriod: { year: 2027, month: 1 } })).toContain("Resumo de 2026");
    expect(render({ initialPeriod: { year: 2027, month: 1 }, initialScope: "b" })).toContain("Resumo de 2025");
  });

  it("um marketplace sem nenhum lançamento abre no ano pedido e não oferece outro", () => {
    const html = render({ initialScope: "c" });
    expect(html).toContain("Sem lançamentos em 2026 para este filtro.");
    expect(html).not.toContain("Ver 20");
  });

  it("o aviso de ano vazio leva ao ano mais recente com lançamentos", () => {
    const empty = (latestYear: number | null) =>
      renderToStaticMarkup(createElement(EmptyYear, { year: 2024, latestYear, onOpen: () => {} }));
    expect(empty(2026)).toMatch(
      /Sem lançamentos em 2024 para este filtro\.<\/p><button type="button" class="btn-link">Ver 2026<\/button>/,
    );
    expect(empty(null)).not.toContain("<button");
  });

  it("o período de abertura não depende da ordem dos lançamentos", () => {
    const rows = [
      { year: 2025, month: 6 },
      { year: 2026, month: 2 },
      { year: 2026, month: 11 },
      { year: 2024, month: 12 },
    ];
    expect(openingPeriod(rows, { year: 2027, month: 1 })).toEqual({ year: 2026, month: 11 });
    expect(openingPeriod(rows, { year: 2025, month: 1 })).toEqual({ year: 2025, month: 1 });
    expect(openingPeriod([], { year: 2027, month: 1 })).toEqual({ year: 2027, month: 1 });
  });
});

describe("textos do resumo do ano", () => {
  it("a legenda descreve as barras como elas aparecem", () => {
    const html = render();
    expect(html).toContain("Barras apagadas são meses parciais.");
    expect(html).not.toContain("Barras claras");
  });
});
