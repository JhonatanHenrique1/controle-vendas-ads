import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GENERAL, scopedRecords } from "../domain/marketplace";
import { ratio } from "../domain/ratio";
import { revenueAdsTrend, trendMonths, type TrendMonth } from "../domain/trend";
import { trendHighlights } from "../domain/trendHighlights";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { trendPreferencesStore, type TrendPreferences } from "../ui/trendPreferences";
import { overCeiling } from "../ui/trendText";
import { RevenueAdsChart, visibleMonths } from "./RevenueAdsChart";
import { TrendDetail, TrendHighlights } from "./TrendDetail";

const records = scopedRecords(sampleBase(), "alfa", GENERAL);
const months = revenueAdsTrend(records, TODAY, TODAY);
type Limit = Parameters<typeof RevenueAdsChart>[0]["limit"];
const html = (limit: Limit, initial?: Partial<TrendPreferences>, shown: readonly TrendMonth[] = months) =>
  renderToStaticMarkup(
    createElement(RevenueAdsChart, {
      months: shown,
      limit,
      scopeName: "Loja Alfa",
      store: trendPreferencesStore(() => null, initial),
    }),
  );
const text = (page: string) => page.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const count = (page: string, pattern: RegExp) => page.match(pattern)?.length ?? 0;

describe("gráfico de faturamento e Ads", () => {
  it("mostra doze meses, a projeção do mês em andamento e o detalhe do último mês", () => {
    const page = html(null);
    expect(count(page, /class="trend-month[ "]/g)).toBe(12);
    expect(page).toContain('class="trend-projection"');
    expect(text(page)).toMatch(/Dez\/2026 em andamento/);
    expect(text(page)).toMatch(/Faturamento R\$ 22\.323,30/);
    expect(page).not.toContain("trend-ceiling");
  });

  it("teto por par abre a linha em Ads por par, com o tracejado e o rótulo do teto", () => {
    const page = html(500);
    expect(page).toMatch(/aria-pressed="true"[^>]*>Ads por par<\/button>/);
    expect(text(page)).toMatch(/Teto R\$ 5,00/);
  });

  it("teto percentual abre a linha em Ads em % e marca quem passou", () => {
    const page = html({ mode: "percent", units: 40_000 });
    expect(page).toMatch(/aria-pressed="true"[^>]*>Ads em %<\/button>/);
    expect(text(page)).toMatch(/Teto 4,0%/);
    // Todos os meses fictícios passam de 4%.
    expect(count(page, /trend-point trend-point--over/g)).toBe(12);
  });

  it("dentro do teto o ponto é verde; sem teto a linha não usa cor de estado", () => {
    expect(html(100_000)).toContain("trend-point--within");
    expect(html(null)).not.toMatch(/trend-point--(within|over)/);
  });

  it("troca o que as barras e a linha mostram", () => {
    const page = html(null, { bars: "pairs", line: "roas" });
    expect(page).toMatch(/aria-pressed="true"[^>]*>Pares vendidos<\/button>/);
    expect(page).toMatch(/aria-pressed="true"[^>]*>Retorno s\/ Ads<\/button>/);
    expect(page).toMatch(/aria-label="Pares vendidos e Retorno s\/ Ads de Loja Alfa/);
  });

  it("Ocultar tira a linha, os pontos e o teto", () => {
    const page = html(500, { line: "none" });
    expect(page).not.toMatch(/class="trend-(line|point|ceiling)/);
    expect(count(page, /class="trend-bar/g)).toBe(12);
  });

  it("a média só aparece quando ligada, e só com dois meses encerrados", () => {
    expect(html(null)).not.toContain('class="trend-average"');
    expect(html(null, { average: true })).toContain('class="trend-average"');
    const short = trendMonths(
      records,
      [
        { year: 2026, month: 11 },
        { year: 2026, month: 12 },
      ],
      TODAY,
    );
    expect(html(null, { average: true }, short)).not.toContain('class="trend-average"');
    expect(html(null, {}, short)).toMatch(/type="checkbox"[^>]*disabled/);
  });

  it("com 24 meses, cada mês mantém o nome e o ano aparece só no primeiro e em janeiro", () => {
    const periods = Array.from({ length: 24 }, (_, i) => ({ year: 2025 + Math.floor(i / 12), month: (i % 12) + 1 }));
    const page = html(null, {}, trendMonths(records, periods, TODAY));
    expect(count(page, /class="trend-month[ "]/g)).toBe(24);
    expect([...page.matchAll(/class="trend-year"[^>]*>(\d{4})</g)].map(match => match[1])).toEqual(["2025", "2026"]);
  });

  it("um mês por vez entra na ordem do Tab; as setas percorrem os outros", () => {
    expect(count(html(null), /<g class="trend-month[^>]*tabindex="0"/g)).toBe(1);
  });

  it("meses vazios no começo saem, mas ficam pelo menos seis", () => {
    const sparse = months.map((month, index) => (index < 10 ? { ...month, missing: true } : month));
    expect(visibleMonths(sparse)).toHaveLength(6);
    expect(visibleMonths(months.map(month => ({ ...month, missing: true })))).toHaveLength(0);
  });

  it("acima do teto é comparação exata de frações", () => {
    expect(overCeiling(ratio(81, 1000), ratio(8, 100))).toBe(true);
    expect(overCeiling(ratio(8, 100), ratio(8, 100))).toBe(false);
    expect(overCeiling(null, ratio(8, 100))).toBe(false);
    expect(overCeiling(ratio(9, 100), null)).toBe(false);
  });
});

describe("comparar com o ano anterior", () => {
  it("começa desligado; ligado, desenha uma barra de contorno por mês com base no ano anterior", () => {
    expect(html(null)).not.toContain("trend-ghost");
    const page = html(null, { yearAgo: true });
    expect(count(page, /class="trend-ghost"/g)).toBe(12);
    expect(count(page, /class="trend-bar[ "]/g)).toBe(12);
    expect(text(page)).toContain("Mesmo mês do ano anterior");
    // A leitura no desenho e o rodapé dizem contra qual mês e quanto mudou.
    expect(text(page)).toMatch(/R\$ 22\.323,30 · ≈ [+-]\d+,\d% vs Dez\/2025/);
    expect(text(page)).toMatch(/≈ [+-]\d+,\d% \([+-]R\$ [\d.]+,\d\d\) vs Dez\/2025/);
  });

  it("mês sem lançamento no ano anterior não ganha barra nem variação", () => {
    const rows = records.filter(row => !(row.year === 2025 && row.month !== 11));
    const page = html(null, { yearAgo: true }, revenueAdsTrend(rows, TODAY, TODAY));
    expect(count(page, /class="trend-ghost"/g)).toBe(1);
  });

  it("sem nenhum mês do ano anterior o botão fica desligado e explica por quê", () => {
    const rows = records.filter(row => row.year === 2026);
    const page = html(null, { yearAgo: true }, revenueAdsTrend(rows, TODAY, TODAY));
    expect(page).not.toContain("trend-ghost");
    expect(page).toMatch(
      /title="Sem lançamentos nos mesmos meses do ano anterior para comparar\."[^>]*><input type="checkbox" disabled/,
    );
  });
});

describe("frase de leitura", () => {
  it("aparece acima do gráfico com o botão de copiar, e some quando não há frase", () => {
    const page = renderToStaticMarkup(
      createElement(RevenueAdsChart, {
        months,
        limit: null,
        scopeName: "Loja Alfa",
        insight: "Nos últimos 12 meses.",
        store: trendPreferencesStore(() => null),
      }),
    );
    expect(page.indexOf("Nos últimos 12 meses.")).toBeLessThan(page.indexOf("trend-chart"));
    expect(text(page)).toMatch(/Nos últimos 12 meses\. Copiar/);
    expect(html(null)).not.toContain("trend-insight");
  });
});

describe("rodapé do mês", () => {
  const row = (year: number, month: number, pairsSold: number, revenueCents: number, adsSpendCents: number) => ({
    year,
    month,
    pairsSold,
    revenueCents,
    adsSpendCents,
  });
  const rows = [
    row(2026, 11, 300, 3_000_000, 60_000),
    row(2026, 10, 200, 2_500_000, 50_000),
    row(2025, 11, 100, 1_500_000, 30_000),
  ];
  const stores = new Map([
    ["2026-11", 3],
    ["2026-10", 3],
    ["2025-11", 2],
  ]);
  const [november, october, september] = trendMonths(
    rows,
    [
      { year: 2026, month: 11 },
      { year: 2026, month: 10 },
      { year: 2026, month: 9 },
    ],
    TODAY,
    stores,
  );
  const detail = (
    month: TrendMonth,
    bars: "revenue" | "pairs" = "revenue",
    limit: Limit = null,
    locked = false,
    yearAgo = false,
  ) =>
    text(
      renderToStaticMarkup(createElement(TrendDetail, { month, bars, limit, locked, yearAgo, onRelease: () => {} })),
    );

  it("traz pares, ticket, Ads e retorno, com a variação contra o mês e o ano anterior", () => {
    const shown = detail(november!);
    expect(shown).toMatch(/Pares vendidos 300/);
    expect(shown).toMatch(/Ticket médio R\$ 100,00/);
    expect(shown).toMatch(/Gasto em Ads R\$ 600,00/);
    expect(shown).toMatch(/Ads em % 2,0%/);
    expect(shown).toMatch(/Ads por par R\$ 2,00/);
    expect(shown).toMatch(/Retorno s\/ Ads 50,00/);
    expect(shown).toMatch(/Faturamento: \+20,0% vs Out\/2026/);
    expect(shown).toMatch(/\+100,0% vs Nov\/2025 \(2 lojas lançadas, contra 3 agora\)/);
  });

  it("a variação acompanha a métrica das barras", () => {
    expect(detail(november!, "pairs")).toMatch(/Pares vendidos: \+50,0% vs Out\/2026/);
  });

  it("com o ano anterior ligado, mostra também a diferença na unidade da barra", () => {
    expect(detail(november!, "revenue", null, false, true)).toMatch(/\+100,0% \(\+R\$ 15\.000,00\) vs Nov\/2025/);
    expect(detail(november!, "pairs", null, false, true)).toMatch(/\+200,0% \(\+200 pares\) vs Nov\/2025/);
    expect(detail(november!)).not.toContain("15.000,00)");
  });

  it("sem o outro mês, diz que não há com o que comparar", () => {
    expect(detail(october!)).toMatch(/sem lançamento em Set\/2026/);
    expect(detail(september!)).toMatch(/Sem lançamento neste mês/);
  });

  it("avisa acima do teto e mostra como soltar o mês travado", () => {
    expect(detail(november!, "revenue", 150)).toMatch(/Acima do teto de R\$ 1,50/);
    expect(detail(november!, "revenue", 200)).not.toMatch(/Acima do teto/);
    expect(detail(november!, "revenue", null, true)).toMatch(/Soltar mês/);
  });
});

describe("faixa de recordes", () => {
  const chips = (shown: readonly TrendMonth[], locked: string | null = null) =>
    renderToStaticMarkup(
      createElement(TrendHighlights, { highlights: trendHighlights(shown), locked, onToggle: () => {} }),
    );

  it("são quatro botões, com o mês, o valor e o aviso de parcial", () => {
    const page = chips(months);
    expect(count(page, /<button/g)).toBe(4);
    for (const label of ["Maior faturamento", "Menor faturamento", "Menor Ads/par", "Maior Ads/par"])
      expect(text(page)).toContain(label);
    const rows = [
      { year: 2026, month: 10, pairsSold: 100, revenueCents: 500_000, adsSpendCents: 20_000 },
      { year: 2026, month: 11, pairsSold: 100, revenueCents: 700_000, adsSpendCents: 30_000 },
      { year: 2026, month: 12, pairsSold: 100, revenueCents: 600_000, adsSpendCents: 10_000, throughDay: 13 },
    ];
    const partial = trendMonths(rows, rows, TODAY);
    expect(text(chips(partial))).toMatch(/Menor Ads\/par mais eficiente R\$ 1,00 Dez\/2026 \(parcial\)/);
  });

  it("o recorde do mês travado aparece pressionado; com um mês só, a faixa explica por que está vazia", () => {
    const top = trendHighlights(months)[0]!.month.period;
    expect(chips(months, `${top.year}-${String(top.month).padStart(2, "0")}`)).toContain('aria-pressed="true"');
    expect(text(chips(months.slice(-1)))).toMatch(/a partir de dois meses encerrados/);
  });
});
