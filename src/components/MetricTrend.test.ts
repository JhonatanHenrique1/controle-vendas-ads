import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildMonthProjection } from "../domain/projection";
import type { MetricChanges, Variation } from "../domain/metrics";
import { MetricTrend } from "./MetricTrend";
import { ProjectionSummary } from "./ProjectionSummary";

const change = (tenthsOfPercent: bigint): Variation => ({ available: true, tenthsOfPercent });
const render = (props: ComponentProps<typeof MetricTrend>) => renderToStaticMarkup(createElement(MetricTrend, props));
/** O que se lê na tela: sem o texto dos leitores de tela e sem as marcas do HTML. */
const visible = (html: string) => html.replace(/<span class="sr-only">.*?<\/span>/g, "").replace(/<[^>]+>/g, "");

describe("variação do gasto em Ads", () => {
  // Ads −60%, vendas −20%: Retorno s/ Ads dobra e Ads por par cai, então a cor continua verde.
  const changes: MetricChanges = {
    revenue: change(-200n),
    ads: change(-600n),
    roas: change(1000n),
    adsPerPair: change(-500n),
  };

  it("explica o motivo na dica e no leitor de tela, sem julgar com uma palavra", () => {
    const html = render({ id: "ads", change: changes.ads, changes, comparison: "vs outubro" });
    expect(html).toContain("variation--favorable");
    expect(html).toContain('title="Queda -60,0% vs outubro. Gasto caiu mais que o faturamento.');
    expect(html).toContain('<span class="sr-only">Queda -60,0% vs outubro. Gasto caiu mais que o faturamento.</span>');
    expect(html).not.toMatch(/Melhorou|Piorou/);
  });

  it("em tabelas e gráficos ficam só a seta e o percentual", () => {
    expect(visible(render({ id: "ads", change: changes.ads, changes, comparison: "vs outubro" }))).toBe("-60,0%");
  });

  it("usa a variação de faturamento exibida na tela quando ela difere da base de eficiência", () => {
    const html = render({ id: "ads", change: changes.ads, changes, revenue: change(100n), comparison: "vs outubro" });
    expect(html).toContain("Gastou menos e faturou igual ou mais.");
  });

  it("os outros indicadores continuam dizendo se melhoraram", () => {
    expect(render({ id: "revenue", change: change(-200n), changes, comparison: "vs outubro" })).toContain(
      "Queda -20,0% vs outubro. Piorou.",
    );
  });
});

describe("projeção do mês", () => {
  it("o motivo do gasto em Ads segue o ritmo de faturamento exibido, não os totais parciais", () => {
    // 10 dias de novembro contra outubro inteiro: total menor, ritmo diário 50% maior nas vendas e 20% no gasto.
    const records = [
      { year: 2026, month: 11, pairsSold: 150, revenueCents: 1_500_000, adsSpendCents: 120_000, throughDay: 10 },
      { year: 2026, month: 10, pairsSold: 310, revenueCents: 3_100_000, adsSpendCents: 310_000 },
    ];
    const html = renderToStaticMarkup(
      createElement(ProjectionSummary, {
        projection: buildMonthProjection(records, { year: 2026, month: 11 }, { year: 2026, month: 11, day: 11 }),
      }),
    );
    expect(html.match(/Faturamento subiu mais que o gasto\./g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).not.toContain("Sinais mistos");
  });
});
