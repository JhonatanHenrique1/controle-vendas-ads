import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Workspace } from "../domain/marketplace";
import { sampleBase, TODAY } from "../testing/sampleBase";
import type { RangeMode } from "../domain/consolidated";
import { isEstimatedTrend } from "../ui/storeComparison";
import { StoreConsolidated } from "./StoreConsolidated";

const render = (initialPeriod = { year: 2026, month: 11 }, view?: { mode?: RangeMode; clientId?: string }) =>
  renderToStaticMarkup(
    createElement(StoreConsolidated, {
      base: sampleBase(),
      initialPeriod,
      ...(view ? { view } : {}),
      today: TODAY,
      onClose: () => {},
      onClient: () => {},
    }),
  );
/** O quadro de um indicador em "Totais e médias". */
const totals = (html: string) =>
  html.slice(Math.max(0, html.indexOf('id="lojas-indicadores"'))).split("</section>")[0]!;
const tile = (html: string, label: string) =>
  totals(html)
    .split('<div class="total-card">')
    .find(part => part.startsWith(`<dt>${label}</dt>`))!;

describe("consolidado: média por marketplace", () => {
  it("não aparece em Retorno s/ Ads nem em Ads por par, que são razões", () => {
    const html = render();
    for (const label of ["Retorno s/ Ads", "Ads por par"])
      expect(tile(html, label), label).not.toContain("Média por marketplace");
    for (const label of ["Pares vendidos", "Faturamento", "Gasto em Ads", "Pares/dia", "Faturamento/dia", "Ads/dia"])
      expect(tile(html, label), label).toContain("Média por marketplace");
    expect(html).toContain(
      "Retorno s/ Ads e Ads por par do grupo são calculados pelos totais e não têm média por marketplace.",
    );
  });
});

describe("consolidado: escolha de lojas", () => {
  it("começa recolhida, para os totais aparecerem logo", () => {
    const html = render();
    expect(html).toMatch(
      /<button[^>]*aria-expanded="false"[^>]*aria-controls="lojas-escolha"[^>]*>.*?Escolher clientes e marketplaces/,
    );
    expect(html).toMatch(/<div id="lojas-escolha" class="collapse"[^>]*inert=""/);
  });
});

describe("consolidado: sinal de estimativa", () => {
  it("no mês parcial marca só os totais comparados pelo ritmo diário", () => {
    const html = render(TODAY);
    for (const label of ["Pares vendidos", "Faturamento", "Gasto em Ads"])
      expect(tile(html, label), label).toContain("≈");
    for (const label of [
      "Retorno s/ Ads",
      "Ads por par",
      "Pares/dia",
      "Faturamento/dia",
      "Ads/dia",
      "Ticket médio por par",
    ])
      expect(tile(html, label), label).not.toContain("≈");
  });

  it("no ano, a base estimada muda o peso dos meses e marca também as razões", () => {
    expect(isEstimatedTrend("roas", true, true)).toBe(true);
    expect(isEstimatedTrend("revenue", true, false)).toBe(false);
    expect(isEstimatedTrend("roas", true, undefined)).toBe(false);
    expect(isEstimatedTrend("revenue", true, undefined)).toBe(true);
    expect(isEstimatedTrend("revenue", false, undefined)).toBe(false);
  });
});

describe("consolidado: motivo do gasto em Ads", () => {
  it("em Ads/dia compara com o faturamento por dia, não com o total", () => {
    // Fevereiro tem 3 dias a menos: totais −5% e −3%, médias por dia +5,2% e +7,4%.
    const month = (value: number, revenueCents: number, adsSpendCents: number) => ({
      clientId: "a",
      marketplaceId: "s",
      year: 2026,
      month: value,
      pairsSold: 100,
      revenueCents,
      adsSpendCents,
    });
    const base: Workspace = {
      schemaVersion: 4,
      limits: {},
      dailyRecords: [],
      clients: [{ id: "a", name: "Loja A" }],
      marketplaces: [{ id: "s", clientId: "a", name: "Shopee", kind: "marketplace" }],
      records: [month(2, 970_000, 95_000), month(1, 1_000_000, 100_000)],
    };
    const html = renderToStaticMarkup(
      createElement(StoreConsolidated, {
        base,
        initialPeriod: { year: 2026, month: 2 },
        today: TODAY,
        onClose: () => {},
        onClient: () => {},
      }),
    );
    expect(tile(html, "Gasto em Ads")).toContain("Queda -5,0% vs mês anterior. Gasto caiu mais que o faturamento.");
    expect(tile(html, "Ads/dia")).toContain("Alta +5,2% vs mês anterior. Faturamento subiu mais que o gasto.");
  });
});

describe("consolidado: tabelas por cliente", () => {
  it("todas usam as mesmas colunas e cabeçalhos que quebram linha", () => {
    const html = render();
    const groups = html.match(/<table class="store-table wrap-head"><colgroup>.*?<\/colgroup>/g);
    expect(groups).toHaveLength(2);
    expect(new Set(groups).size).toBe(1);
    expect(groups![0]!.match(/<col /g)).toHaveLength(10);
  });
});

it("mostra os sete indicadores por marketplace e o total da seleção", () => {
  const html = render();
  const comparison = html.slice(html.indexOf("Comparativo por marketplace")).split("</section>")[0]!;
  for (const text of [
    "Shopee",
    "Mercado Livre",
    "TikTok",
    "Total",
    "Faturamento",
    "Participação no faturamento",
    "Pares vendidos",
    "Ticket médio por par",
    "Gasto em Ads",
    "Ads sobre faturamento",
    "Retorno s/ Ads",
  ]) {
    expect(comparison).toContain(text);
  }
});

describe("consolidado: períodos", () => {
  it("oferece as sete opções na ordem pedida", () => {
    const group = render().split('aria-label="Intervalo do consolidado"')[1]!.split("</div>")[0]!;
    expect([...group.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map(match => match[1])).toEqual([
      "Mês",
      "30 dias",
      "3 meses",
      "6 meses",
      "12 meses",
      "Ano inteiro",
      "Todo o período",
    ]);
  });

  it("3 meses começa só com meses fechados, com a legenda e o último mês fechado escolhido", () => {
    const html = render(TODAY, { mode: "three" });
    expect(html).toContain("Set/2026 a Nov/2026 · 3 meses fechados");
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""[^>]*\/>\s*<span>Apenas meses fechados<\/span>/);
    const month = html.split('<select id="lojas-periodo"')[1]!.split("</select>")[0]!;
    expect(month).toContain('<option value="2026-11" selected="">');
    expect(month).not.toContain('<option value="2026-12"');
  });

  it("a opção de meses fechados não aparece no mês nem no ano", () => {
    for (const mode of ["month", "days", "year", "all"] as const)
      expect(render(TODAY, { mode }), mode).not.toContain("Apenas meses fechados");
  });
});

describe("consolidado: cliente do filtro rápido", () => {
  it("abre já filtrado pelo cliente pedido", () => {
    const html = render(TODAY, { mode: "six", clientId: "alfa" });
    expect(html).toMatch(/<select id="lojas-cliente"[^>]*>.*?<option value="alfa" selected="">/s);
    expect(totals(html)).not.toContain("Beta");
  });

  it("o seletor do topo diz que abre o cliente no mensal", () => {
    expect(render()).toContain("Abrir cliente no mensal");
  });
});

describe("consolidado: totais", () => {
  it("separa os quatro números principais das médias operacionais", () => {
    const html = totals(render());
    const [main, daily] = [
      html.split('class="totals-main"')[1]!.split("</dl>")[0]!,
      html.split('class="totals-daily"')[1]!.split("</dl>")[0]!,
    ];
    const labels = (part: string) =>
      [...part.matchAll(/<div class="total-card"><dt>([^<]+)<\/dt>/g)].map(match => match[1]);
    expect(labels(main)).toEqual(["Faturamento", "Gasto em Ads", "Retorno s/ Ads", "Pares vendidos"]);
    expect(labels(daily)).toEqual(["Faturamento/dia", "Pares/dia", "Ads/dia", "Ads por par", "Ticket médio por par"]);
  });

  it("mostra o Ads em % ao lado do retorno", () => {
    expect(tile(render(), "Retorno s/ Ads")).toMatch(
      /<small class="metric__share" title="Ads em % do faturamento">\(\d+,\d%\)<\/small>/,
    );
  });

  it("mostra a média por mês só nos totais e só quando há vários meses", () => {
    const html = render(TODAY, { mode: "six" });
    for (const label of ["Faturamento", "Gasto em Ads", "Pares vendidos"])
      expect(tile(html, label), label).toContain("Média/mês");
    for (const label of ["Retorno s/ Ads", "Faturamento/dia", "Ads por par"])
      expect(tile(html, label), label).not.toContain("Média/mês");
    expect(tile(html, "Faturamento")).toContain("6 meses");
    expect(tile(render(), "Faturamento")).not.toContain("Média/mês");
  });

  it("com um só marketplace não repete o total como média por marketplace", () => {
    const base = sampleBase();
    const only = base.marketplaces.find(market => market.clientId === "alfa")!;
    const single: Workspace = {
      ...base,
      clients: base.clients.filter(client => client.id === "alfa"),
      marketplaces: [only],
      records: base.records.filter(row => row.marketplaceId === only.id),
      dailyRecords: [],
    };
    const html = totals(
      renderToStaticMarkup(
        createElement(StoreConsolidated, {
          base: single,
          initialPeriod: { year: 2026, month: 11 },
          today: TODAY,
          onClose: () => {},
          onClient: () => {},
        }),
      ),
    );
    expect(html).toContain("Faturamento");
    expect(html).not.toContain("édia por marketplace");
  });

  it("cliente sem período anterior vê o motivo, não linhas de comparação vazias", () => {
    const html = totals(render({ year: 2025, month: 2 }, { mode: "six" }));
    expect(html).toContain("Sem período anterior para comparar");
    expect(tile(html, "Faturamento")).not.toContain("comparison-baseline");
  });

  it("identifica que a variação usa as mesmas lojas", () => {
    expect(totals(render())).toContain("Variação: mesmas lojas");
  });
});

describe("gráfico do Consolidado", () => {
  const months = (html: string) =>
    [...html.matchAll(/class="trend-month[^>]*aria-label="([^,"]+)/g)].map(match => match[1]);

  it("mostra os mesmos meses da janela escolhida", () => {
    expect(months(render(TODAY, { mode: "three" }))).toEqual(["Set/2026", "Out/2026", "Nov/2026"]);
    // De dez/2024, o mês antigo da Loja Beta, a dez/2026.
    expect(months(render(TODAY, { mode: "all" }))).toHaveLength(25);
  });

  it("no mês e em 30 dias continua com 12 meses", () => {
    for (const mode of ["month", "days"] as const) expect(months(render(TODAY, { mode })), mode).toHaveLength(12);
  });
});

describe("evolução anual no Consolidado", () => {
  it("aparece em 12 meses, ano inteiro e todo o período, com mais de um ano lançado", () => {
    for (const mode of ["twelve", "year", "all"] as const)
      expect(render(TODAY, { mode }), mode).toContain("Evolução anual");
    for (const mode of ["month", "days", "three", "six"] as const)
      expect(render(TODAY, { mode }), mode).not.toContain("Evolução anual");
  });

  it("o faturamento do ano é a soma dos lançamentos de todas as lojas escolhidas", () => {
    const base = sampleBase();
    const total = base.records.filter(row => row.year === 2025).reduce((sum, row) => sum + row.revenueCents, 0);
    const shown = render(TODAY, { mode: "all" })
      .split("Evolução anual")[1]!
      .split("</table>")[0]!
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");
    expect(shown).toContain(
      `2025 ano completo ${(total / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`.replace(
        /\s/g,
        " ",
      ),
    );
  });
});

describe("período anterior com meses faltando", () => {
  // Doze meses escolhidos (dez/2025 a nov/2026) contra onze lançados nas mesmas lojas, de jan a nov/2025.
  it("com pelo menos metade, estima pela média por mês e mostra a contagem", () => {
    const html = totals(render(TODAY, { mode: "twelve" }));
    expect(tile(html, "Faturamento").replace(/<[^>]+>/g, "")).toMatch(
      /≈.*Período anterior, média\/mês \(11 de 12 meses\)/,
    );
    expect(html).toContain("≈ Variação pela média por mês lançado: Dez/2024 a Nov/2025 tem 11 de 12 meses");
  });

  it("com menos da metade, não força a comparação", () => {
    const html = totals(render({ year: 2026, month: 4 }, { mode: "twelve" }));
    expect(html).toContain("A comparação exige pelo menos 6 de 12 em cada lado.");
    expect(tile(html, "Faturamento")).not.toContain("Período anterior");
  });
});
