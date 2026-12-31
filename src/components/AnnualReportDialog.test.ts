import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EVERYTHING, setAnnualItem } from "../domain/annualReport";
import { GENERAL, type Workspace } from "../domain/marketplace";
import { AnnualReportDialog } from "./AnnualReportDialog";

const base: Workspace = {
  schemaVersion: 4,
  clients: [{ id: "one", name: "Loja fictícia" }],
  marketplaces: [{ id: "a", clientId: "one", name: "Shopee", kind: "marketplace" }],
  records: [
    { clientId: "one", marketplaceId: "a", year: 2026, month: 1, pairsSold: 1, revenueCents: 100, adsSpendCents: 10 },
  ],
  limits: {},
  dailyRecords: [],
};
const render = (scope = GENERAL) =>
  renderToStaticMarkup(
    createElement(AnnualReportDialog, {
      base,
      clientId: "one",
      clientName: "Loja fictícia",
      initialScope: scope,
      initialYear: 2026,
      today: { year: 2026, month: 11, day: 10 },
      dirty: false,
      onClose: () => {},
    }),
  );

afterEach(() => vi.unstubAllGlobals());

describe("janela do relatório anual", () => {
  it("diz que a comparação com o ano anterior inclui o total do ano e qual indicador vai para o gráfico", () => {
    const html = render();
    expect(html).toContain("Contra 2025 (cada mês e o total do ano)");
    expect(html).toContain("Gráfico mês a mês (Faturamento)");
  });

  it("abre com a escolha guardada e o gráfico acompanha o primeiro indicador marcado", () => {
    const saved = JSON.stringify(setAnnualItem(EVERYTHING, "revenue", false));
    vi.stubGlobal("window", { localStorage: { getItem: () => saved, setItem: () => {}, removeItem: () => {} } });
    expect(render()).toContain("Gráfico mês a mês (Pares vendidos)");
  });

  it("mantém Marcar tudo na tela, para o teclado não perder o lugar", () => {
    expect(render()).toContain("Marcar tudo");
    expect(render("a")).not.toContain("Ano por marketplace");
  });
});
