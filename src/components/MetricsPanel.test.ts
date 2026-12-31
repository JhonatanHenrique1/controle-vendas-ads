import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildMonthView } from "../domain/metrics";
import { MetricsPanel } from "./MetricsPanel";

const today = { year: 2026, month: 12, day: 14 };
const october = { year: 2026, month: 10 };
/** Setembro: Ads R$ 1.000 e vendas R$ 10.000. Outubro é dado em cada teste. */
const september = { year: 2026, month: 9, pairsSold: 100, revenueCents: 1_000_000, adsSpendCents: 100_000 };

function render(
  sold: { pairsSold: number; revenueCents: number; adsSpendCents: number },
  props: Partial<ComponentProps<typeof MetricsPanel>> = {},
) {
  return renderToStaticMarkup(
    createElement(MetricsPanel, {
      view: buildMonthView([{ ...october, ...sold }, september], october, today),
      projection: null,
      today,
      status: "past",
      previousStatus: "past",
      ...props,
    }),
  );
}
const growing = { pairsSold: 300, revenueCents: 3_000_000, adsSpendCents: 234_000 };

describe("painel do mês", () => {
  it("escreve por extenso o motivo da variação do gasto em Ads, uma vez só", () => {
    const html = render(growing);
    expect(
      html.match(/class="metric__reason variation--favorable" aria-hidden="true">faturamento subiu mais que o gasto</g),
    ).toHaveLength(1);
    expect(render({ pairsSold: 40, revenueCents: 400_000, adsSpendCents: 90_000 })).toContain(
      'variation--unfavorable" aria-hidden="true">faturamento caiu mais que o gasto<',
    );
  });

  it("escreve 1 dia no singular no mês salvo só até o dia 1º", () => {
    const html = renderToStaticMarkup(
      createElement(MetricsPanel, {
        view: buildMonthView([{ ...october, ...growing, throughDay: 1 }, september], october, today),
        projection: null,
        today,
        status: "past",
        previousStatus: "past",
      }),
    );
    expect(html).toContain("Pares ÷ 1 dia (até 01/10)");
    expect(html).not.toContain("1 dias");
  });

  it("sem mudança no gasto não há motivo a mostrar", () => {
    expect(render({ ...growing, adsSpendCents: 100_000 })).not.toContain("metric__reason");
  });

  it("mostra o peso do Ads ao lado do Retorno s/ Ads, e só nele", () => {
    // R$ 2.340 de Ads em R$ 30.000: retorno de 12,82x, Ads em 7,8% do faturamento.
    const html = render(growing);
    expect(html.match(/metric__share/g)).toHaveLength(1);
    expect(html).toContain('<small class="metric__share" title="Ads em % do faturamento">(7,8%)</small>');
    expect(render({ ...growing, adsSpendCents: 0 })).not.toContain("metric__share");
  });

  it("usa os mesmos nomes das tabelas e dos relatórios", () => {
    const html = render(growing);
    for (const label of ["Pares vendidos", "Faturamento", "Pares/dia", "Gasto em Ads", "Retorno s/ Ads", "Ads por par"])
      expect(html).toContain(`<span>${label}</span>`);
    expect(html).not.toMatch(/Valor Vendido|Valor Gasto por Par|Média de Pares/);
  });

  it("o título recebe foco pelo programa e só oferece a volta quando a tela pede", () => {
    expect(render(growing)).toContain('<h2 id="painel-titulo" class="panel-title" tabindex="-1">');
    expect(render(growing)).not.toContain("Voltar ao histórico");
    expect(render(growing, { onBackToHistory: vi.fn() })).toMatch(
      /<\/h2><button type="button" class="btn-link metrics-back">Voltar ao histórico<\/button>/,
    );
  });
});
