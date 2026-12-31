import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { outsideText, withAllMonths } from "../ui/historySum";
import { HistoryTable } from "./HistoryTable";

const month = (value: number, pairsSold: number) => ({
  year: 2026,
  month: value,
  pairsSold,
  revenueCents: pairsSold * 10_000,
  adsSpendCents: pairsSold * 500,
});
const records = [month(10, 300), month(9, 200), month(8, 100)];
const render = (props: Partial<ComponentProps<typeof HistoryTable>> = {}) =>
  renderToStaticMarkup(
    createElement(HistoryTable, {
      records,
      today: { year: 2026, month: 12, day: 14 },
      selected: { year: 2026, month: 10 },
      onOpen: () => {},
      onDelete: () => {},
      ...props,
    }),
  );

describe("histórico: somar meses", () => {
  it("sem as propriedades novas abre com a soma desligada, como antes", () => {
    const html = render();
    expect(html).not.toContain("Total selecionado");
    expect(html).not.toContain('data-sum-mode="true"');
  });

  it("recebe a escolha de fora e soma só os meses marcados", () => {
    const html = render({ sum: { enabled: true, keys: ["2026-10", "2026-08"] } });
    expect(html).toContain("<span>2 meses</span>");
    expect(html).toContain('history-summary-value--pairs">400</td>');
    expect(html).not.toContain("ficou fora do total");
  });

  it("mês marcado sem lançamento aqui fica fora do total, e a contagem mostra", () => {
    const html = render({ sum: { enabled: true, keys: ["2026-10", "2026-07"] } });
    expect(html).toContain("<span>1 de 2 meses</span>");
    expect(html).toContain('history-summary-value--pairs">300</td>');
    expect(html).toContain("1 mês marcado não tem lançamento aqui e ficou fora do total.");
  });

  it("se nenhum dos meses marcados existe aqui, a seleção ainda pode ser limpa", () => {
    const html = render({ sum: { enabled: true, keys: ["2025-01", "2025-02"] } });
    expect(html).toContain("2 meses marcados não têm lançamento aqui e ficaram fora do total.");
    expect(html).not.toContain("Total selecionado");
    expect(html).toMatch(/<button type="button" class="btn-link history-clear-selection">Limpar seleção/);
  });

  it("marcar todos inclui os meses daqui e mantém os escolhidos em outro marketplace", () => {
    expect(withAllMonths(["2026-07", "2026-10"], ["2026-10", "2026-09"])).toEqual(["2026-07", "2026-10", "2026-09"]);
  });

  it("sem mês de fora não há aviso", () => {
    expect(outsideText(0)).toBe("");
  });
});
