import { describe, expect, it } from "vitest";
import { EVERYTHING, setAnnualItem, type AnnualItem, type AnnualOptions } from "../domain/annualReport";
import { GENERAL, type Workspace } from "../domain/marketplace";
import { buildPerformanceReport } from "../domain/performanceReport";
import { createAnnualPdf } from "./annualPdf";
import { pdfStreams, pdfText } from "./pdfText";

const today = { year: 2026, month: 11, day: 10 };
const now = new Date(2026, 10, 10, 9, 30);
const record = (
  year: number,
  month: number,
  pairsSold: number,
  revenueCents: number,
  adsSpendCents: number,
  marketplaceId = "a",
) => ({ clientId: "one", marketplaceId, year, month, pairsSold, revenueCents, adsSpendCents });

function workspace(): Workspace {
  return {
    schemaVersion: 4,
    clients: [{ id: "one", name: "Loja fictícia" }],
    marketplaces: [
      { id: "a", clientId: "one", name: "Shopee", kind: "marketplace" },
      { id: "b", clientId: "one", name: "Mercado Livre", kind: "marketplace" },
    ],
    records: [
      ...Array.from({ length: 10 }, (_, i) => record(2025, i + 1, 100, 1_000_000, 70_000)),
      ...Array.from({ length: 10 }, (_, i) => record(2026, i + 1, 100 + i * 10, 1_500_000 + i * 30_000, 123_000)),
      record(2026, 4, 7, 90_000, 5_000, "b"),
      record(2025, 11, 300, 3_000_000, 210_000),
      { ...record(2026, 11, 120, 1_350_000, 90_000), throughDay: 9 },
    ],
    limits: {},
    dailyRecords: [],
  };
}
const without = (...ids: AnnualItem[]) => ids.reduce((options, id) => setAnnualItem(options, id, false), EVERYTHING);
const only = (...ids: AnnualItem[]) =>
  Object.fromEntries(Object.keys(EVERYTHING).map(id => [id, ids.includes(id as AnnualItem)])) as AnnualOptions;
async function print(options: AnnualOptions, scope = GENERAL, base = workspace()) {
  const pdf = createAnnualPdf(
    buildPerformanceReport(base, "one", scope, { kind: "year", year: 2026 }, today),
    options,
    now,
  );
  const pages = await pdfText(pdf);
  return { pdf, pages, rows: pages.flat(), all: pages.flat().join("\n") };
}

/** Linhas de uma página sem o cabeçalho e o rodapé, que se repetem em todas. */
const body = (page: string[]) => {
  const start = page.findIndex(row => row.startsWith("Geral da loja"));
  return page
    .slice(start + 1)
    .filter(row => !row.startsWith("Controle de Vendas & Ads |") && !/^\d+ \/ \d+$/.test(row));
};

describe("PDF do relatório anual", () => {
  it("imprime os totais do ano, a linha do ano e cada marketplace com os próprios valores", async () => {
    const { rows, all } = await print(EVERYTHING);
    const after = (label: string) => {
      const at = rows.indexOf(label);
      return rows.slice(at + 1, at + 3);
    };
    expect(after("Faturamento")).toEqual(["R$ 177.900,00", "+64,4% vs 2025"]);
    expect(after("Ads/dia")).toEqual(["R$ 42,33", "+76,4% vs 2025"]);
    expect((await print(without("cards"))).rows).not.toContain("+64,4% vs 2025");
    expect(all).toContain("Ano de 2026\nR$ 177.900,00\n+64,4%\n1.577\n+45,7%");
    expect(all).toContain("Novembro\nParcial até 09/11\nR$ 13.500,00\n~ +162,7%\n~ +50,0%");
    expect(all).toContain("Ano por marketplace");
    expect(all).toContain("Shopee\n10 de 11 comparados\nR$ 177.000,00\n+63,5%");
    expect(all).toContain("Mercado Livre\n0 de 1 comparado\nR$ 900,00\n-");
    expect(all).toContain("Todos\nR$ 177.900,00\n+64,4%");
  });

  it("o gráfico traz as duas variações de cada mês e barras na proporção dos valores", async () => {
    const { rows, pdf } = await print(EVERYTHING);
    const twelve = (label: string) => {
      const at = rows.indexOf(label);
      return rows.slice(at + 1, at + 13);
    };
    expect(twelve("vs mês ant.")).toEqual([
      "-",
      "+2,0%",
      "+2,0%",
      "+7,7%",
      "-3,6%",
      "+1,9%",
      "+1,8%",
      "+1,8%",
      "+1,8%",
      "+1,7%",
      "~ +162,7%",
      "-",
    ]);
    expect(twelve("vs 2025")).toEqual([
      "+50,0%",
      "+53,0%",
      "+56,0%",
      "+68,0%",
      "+62,0%",
      "+65,0%",
      "+68,0%",
      "+71,0%",
      "+74,0%",
      "+77,0%",
      "~ +50,0%",
      "-",
    ]);
    const heights = new Map<string, number[]>();
    let color = "";
    for (const row of (await pdfStreams(pdf))[0]!.split("\n")) {
      if (row.endsWith(" rg")) color = row;
      const bar = /^\S+ \S+ (\S+) (\S+) re$/.exec(row);
      if (bar && Math.abs(Number(bar[1])) < 15 && Math.abs(Number(bar[2])) > 8)
        heights.set(color, [...(heights.get(color) ?? []), Math.abs(Number(bar[2]))]);
    }
    const [before, current, partial] = [...heights.values()].sort(
      (a, b) => b.length - a.length || Math.max(...b) - Math.max(...a),
    );
    expect([before!.length, current!.length, partial!.length]).toEqual([11, 10, 1]);
    // Maior valor: novembro de 2025, 30.000. Janeiro de 2026 vale 15.000 e novembro de 2026, 13.500.
    expect(current![0]! / Math.max(...before!)).toBeCloseTo(0.5, 2);
    expect(partial![0]! / Math.max(...before!)).toBeCloseTo(0.45, 2);
  });

  it("nenhuma tabela deixa a linha de totais ou a legenda sozinha na folha seguinte", async () => {
    const choices = [
      only("revenue", "vsMonth", "cards", "chart", "months"),
      only("revenue", "vsYear", "cards", "months", "markets"),
      only("revenue", "pairs", "ticketPerPair", "vsMonth", "vsYear", "cards", "chart", "months"),
      only("revenue", "pairs", "vsYear", "cards", "months", "markets"),
    ];
    for (let extra = 0; extra <= 14; extra++) {
      const base = workspace();
      for (let i = 0; i < extra; i++) {
        base.marketplaces.push({ id: `x${i}`, clientId: "one", name: `Canal ${i}`, kind: "marketplace" });
        base.records.push(record(2026, 3, 5, 50_000, 1_000, `x${i}`));
      }
      for (const [index, options] of choices.entries()) {
        const { pages } = await print(options, GENERAL, base);
        for (const page of pages.slice(1)) {
          const rows = body(page),
            name = `${extra} canais, escolha ${index}: ${rows.join(" | ")}`;
          expect(rows.length, name).toBeGreaterThan(6);
          expect(
            rows.findIndex(row => row === "Todos") === -1 || rows.some(row => /comparados?$/.test(row)),
            name,
          ).toBe(true);
        }
      }
    }
  });

  it("as observações só falam do que está no arquivo", async () => {
    const flat = async (options: AnnualOptions) => (await print(options)).all.replace(/\n/g, " ");
    // Sem gráfico e sem tabela não há mês nenhum para explicar.
    const totals = await flat(without("chart", "months"));
    expect(totals).not.toMatch(/Cada mês compara|lançado em só um dos lados/);
    expect(totals).toContain("Alta ou queda");
    expect(await flat(only("revenue", "vsMonth", "cards", "notes"))).not.toMatch(/Cada mês|Alta ou queda/);
    // Só o gráfico: nenhuma variação do ano e só o indicador desenhado.
    const chart = await flat(without("cards", "months", "markets"));
    expect(chart).not.toContain("A variação do ano");
    expect(chart).not.toMatch(/Retorno s\/ Ads =|Ads por par =|A cor de/);
    // A frase da cor usa o nome do indicador que aparece.
    expect(await flat(EVERYTHING)).toContain("A cor de Gasto em Ads e Ads/dia considera");
    expect(await flat(without("ads"))).toContain("A cor de Ads/dia considera");
  });

  it("com tudo marcado traz os nove indicadores, as duas comparações e o total do ano", async () => {
    const { rows, all } = await print(EVERYTHING);
    expect(all).toContain("Relatório anual");
    for (const label of [
      "Faturamento",
      "Pares vendidos",
      "Ticket médio por par",
      "Gasto em Ads",
      "Retorno s/ Ads",
      "Ads por par",
      "Faturamento/dia",
      "Pares/dia",
      "Ads/dia",
    ])
      expect(rows, label).toContain(label);
    expect(rows).toContain("vs mês ant.");
    expect(rows).toContain("vs 2025");
    expect(rows).toContain("Ano de 2026");
    // Fevereiro: 15.300 contra 15.000 em janeiro e contra 10.000 em fevereiro de 2025.
    const february = rows.lastIndexOf("R$ 15.300,00");
    expect(rows.slice(february, february + 3)).toEqual(["R$ 15.300,00", "+2,0%", "+53,0%"]);
  });

  it("sem Ads por par, nem o nome nem o valor aparecem em lugar nenhum do arquivo", async () => {
    const shown = (await print(EVERYTHING)).all;
    expect(shown).toContain("R$ 12,30"); // janeiro de 2026: 1.230,00 ÷ 100 pares
    const { all, pdf } = await print(without("adsPerPair"));
    expect(all).not.toMatch(/Ads\s*(por|\/)\s*par\b/i);
    expect(all).not.toContain("R$ 12,30");
    expect(all).toContain("Gasto em Ads");
    expect(all).toContain("Retorno s/ Ads");
    expect(await pdf.text()).not.toMatch(/Ads\s*(por|\/)\s*par\b/i);
  });

  it("cada indicador desmarcado some dos textos, das tabelas e do gráfico", async () => {
    const { all } = await print(without("ads", "roas", "adsPerPair", "adsPerDay", "ticketPerPair"));
    expect(all.replace("Controle de Vendas & Ads", "")).not.toMatch(
      /Retorno s\/ Ads|Ticket|Gasto|Ads\/dia|Ads por|Ads\/par/,
    );
    const pairs = await print(without("revenue", "ticketPerPair", "revenuePerDay", "roas"));
    expect(pairs.all).not.toMatch(/Faturamento|faturamento/);
    expect(pairs.all).toContain("Pares vendidos mês a mês");
  });

  it("cada comparação desligada some sozinha", async () => {
    const noYear = await print(without("vsYear"));
    expect(noYear.all).not.toContain("2025");
    expect(noYear.rows).toContain("vs mês ant.");
    const noMonth = await print(without("vsMonth"));
    expect(noMonth.all).not.toMatch(/mês ant/i);
    expect(noMonth.rows).toContain("vs 2025");
    const neither = await print(without("vsMonth", "vsYear"));
    expect(neither.all).not.toMatch(/%/);
    expect(neither.all).not.toContain("2025");
  });

  it("cada parte pode ser desligada sem levar as outras", async () => {
    expect((await print(without("markets"))).all).not.toContain("Ano por marketplace");
    expect((await print(without("months"))).all).not.toContain("Mês a mês");
    expect((await print(without("chart"))).all).not.toContain("Faturamento mês a mês");
    expect((await print(without("notes"))).all).not.toContain("Observações e critérios");
    const table = await print(only("revenue", "vsMonth", "vsYear", "months"));
    expect(table.pages).toHaveLength(1);
    expect(table.all).toContain("Outubro");
  });

  it("identifica mês parcial, estimativa e marketplace presente em só um dos lados", async () => {
    const { all, rows } = await print(EVERYTHING);
    expect(all).toContain("Parcial até 09/11");
    // Novembro: 13.500 em 9 dias contra 9/30 de 30.000 = 9.000.
    expect(rows).toContain("~ +50,0%");
    expect(all).toContain("ritmo diário");
    expect(all.replace(/\n/g, " ")).toMatch(/Mercado Livre \(abr\)/);
  });

  it("o total do ano compara só meses completos e diz quantos são", async () => {
    const { all } = await print(EVERYTHING);
    expect(all.replace(/\n/g, " ")).toContain("10 meses completos lançados nos dois anos");
  });

  it("em um marketplace só, não traz a tabela por marketplace", async () => {
    const { all } = await print(EVERYTHING, "a");
    expect(all).not.toContain("Ano por marketplace");
    expect(all).not.toContain("Mercado Livre");
  });

  it("recusa uma escolha que deixaria o arquivo vazio", () => {
    const report = buildPerformanceReport(workspace(), "one", GENERAL, { kind: "year", year: 2026 }, today);
    expect(() => createAnnualPdf(report, only("cards", "chart", "months"), now)).toThrow("indicador");
  });

  it("ano só com zeros e valores muito grandes continua legível", async () => {
    const base = workspace();
    base.records = [record(2025, 1, 0, 0, 0), record(2026, 1, 0, 0, 0)];
    expect((await print(EVERYTHING, GENERAL, base)).all).toContain("R$ 0,00");
    base.records = [record(2025, 1, 1, 1, 1), record(2026, 1, 999_999_999, 900_000_000_000_00, 900_000_000_00)];
    expect((await print(EVERYTHING, GENERAL, base)).all).toContain("R$");
  });
});
