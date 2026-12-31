import { describe, expect, it } from "vitest";
import { GENERAL, type Workspace } from "../domain/marketplace";
import { buildPerformanceReport, REPORT_INDICATORS } from "../domain/performanceReport";
import { createPerformancePdf } from "./performancePdf";
import { pdfStreams, pdfText } from "./pdfText";

const today = { year: 2026, month: 11, day: 10 };
const now = new Date(2026, 10, 10, 9, 30);
const record = (
  month: number,
  marketplaceId: string,
  pairsSold: number,
  revenueCents: number,
  adsSpendCents: number,
) => ({ clientId: "one", marketplaceId, year: 2026, month, pairsSold, revenueCents, adsSpendCents });

function workspace(channels = 2): Workspace {
  const ids = Array.from({ length: channels }, (_, index) => `m${index}`);
  return {
    schemaVersion: 4,
    clients: [{ id: "one", name: "Loja fictícia" }],
    marketplaces: ids.map((id, index) => ({
      id,
      clientId: "one",
      name: `Canal ${index + 1}`,
      kind: "marketplace" as const,
    })),
    records: ids.flatMap((id, index) =>
      [5, 6, 7, 8, 9, 10].map(month =>
        record(month, id, 40 + month * 3 + index, 400_000 + month * 21_000 + index * 5_000, 30_000 + month * 900),
      ),
    ),
    limits: {},
    dailyRecords: [],
  };
}
const month = (base: Workspace, scope: string, number = 10, comment = "") =>
  createPerformancePdf(
    buildPerformanceReport(base, "one", scope, { kind: "month", period: { year: 2026, month: number } }, today),
    comment,
    now,
  );
/** Frases quebradas em linhas voltam a ser uma só. */
const printed = async (pdf: Blob) => (await pdfText(pdf)).flat().join(" ");

/** O relatório do mês não pode mudar por causa do anual, que usa a mesma página. Só atualize a cópia se a mudança for pedida. */
describe("PDF do relatório mensal", () => {
  it("continua com o mesmo desenho na visão geral e em um marketplace", async () => {
    expect((await pdfStreams(month(workspace(), GENERAL))).join("\n")).toMatchSnapshot("geral");
    expect((await pdfStreams(month(workspace(), "m0"))).join("\n")).toMatchSnapshot("um marketplace");
  });

  it("com muitos marketplaces quebra a página, repete o cabeçalho e numera as folhas", async () => {
    const pages = await pdfText(month(workspace(24), GENERAL));
    expect(pages.length).toBeGreaterThan(2);
    pages.forEach((rows, index) => {
      expect(rows).toContain("Loja fictícia");
      expect(rows).toContain(`${index + 1} / ${pages.length}`);
    });
    expect(pages.flat()).toContain("Canal 24");
  });
});

describe("mês parcial no PDF", () => {
  const partial = (...days: number[]) => {
    const base = workspace();
    base.records.push(
      ...days.map((throughDay, index) => ({ ...record(11, `m${index}`, 30, 260_000, 21_000), throughDay })),
    );
    return base;
  };
  it("diz até que dia vale no cabeçalho de todas as folhas e nas propriedades do arquivo", async () => {
    const pdf = month(partial(9, 9), GENERAL, 11);
    for (const rows of await pdfText(pdf)) expect(rows).toContain("Novembro 2026, até 09/11");
    expect(new TextDecoder("windows-1252").decode(await pdf.arrayBuffer())).toContain(
      "/Title (Relatório de desempenho - Loja fictícia - Novembro 2026, até 09/11)",
    );
  });
  it("a leitura marca como aproximado o que os cartões marcam", async () => {
    const all = await printed(month(partial(9, 9), GENERAL, 11));
    expect(all).toMatch(/Faturamento ~ [+-][\d,]+% vs Outubro 2026 \(totais comparados pelo ritmo diário\)/);
    expect(all).toMatch(/Gasto em Ads ~ [+-][\d,]+%: /);
    // Ticket é razão entre totais do mesmo período: não é estimativa.
    expect(all).toMatch(/Ticket médio por par [+-][\d,]+%\./);
    expect(await printed(month(workspace(), GENERAL))).not.toContain("~ +");
  });
  it("com datas diferentes, o complemento quebra a linha em vez de invadir o nome do cliente", async () => {
    const [first] = await pdfText(month(partial(8, 9), GENERAL, 11));
    expect(first).toContain("Novembro 2026, parcial (datas");
    expect(first).toContain("diferentes por canal)");
  });
});

describe("leitura do período", () => {
  it("diz o motivo da variação do gasto em Ads", async () => {
    const base = workspace(1);
    base.records = [record(9, "m0", 100, 500_000, 40_000), record(10, "m0", 120, 600_000, 44_000)];
    expect(await printed(month(base, GENERAL))).toContain("Gasto em Ads +10,0%: faturamento subiu mais que o gasto.");
    base.records = [record(9, "m0", 100, 500_000, 40_000), record(10, "m0", 80, 400_000, 24_000)];
    expect(await printed(month(base, GENERAL))).toContain("Gasto em Ads -40,0%: gasto caiu mais que o faturamento.");
  });
  it("não afirma sobre vendas o que só vale para o faturamento, nem compara variações iguais", async () => {
    const reading = async (pairs: number, revenueCents: number, adsCents: number) => {
      const base = workspace(1);
      base.records = [record(9, "m0", 1000, 8_000_000, 500_000), record(10, "m0", pairs, revenueCents, adsCents)];
      return printed(month(base, GENERAL));
    };
    expect(await reading(850, 8_160_000, 400_000)).toContain(
      "Gasto em Ads -20,0%: gastou menos e faturou igual ou mais.",
    );
    expect(await reading(1200, 8_800_000, 550_000)).toContain("Gasto em Ads +10,0%: eficiência melhorou.");
    expect(await reading(1200, 9_600_000, 0)).toContain("Gasto em Ads -100,0%: gasto em Ads zerado ou quase.");
    expect(await reading(1200, 9_600_000, 600_000)).toContain(
      "Gasto em Ads +20,0%: gasto e faturamento variaram juntos.",
    );
  });
  it("avisa quando um marketplace foi lançado em só um dos meses", async () => {
    const base = workspace();
    base.records = base.records.filter(row => row.marketplaceId !== "m1" || row.month !== 10);
    expect(await printed(month(base, GENERAL))).toMatch(
      /As variações incluem a falta de Canal 2, sem lançamento em outubro \(\d+,\d% do faturamento de setembro\)\./,
    );
    expect(await printed(month(workspace(), GENERAL))).not.toContain("As variações incluem");
    expect(await printed(month(base, "m0"))).not.toContain("As variações incluem");
  });
  it("o comentário sai no relatório, sem os emojis que a fonte não tem, e sem ele não há título vazio", async () => {
    const all = await printed(month(workspace(), GENERAL, 10, "Campanha nova 🚀\nPróximo mês: repor o 38."));
    expect(all).toMatch(/Comentário Campanha nova\s+Próximo mês: repor o 38\./);
    expect(await printed(month(workspace(), GENERAL))).not.toContain("Comentário");
  });
  it("usa na tabela os mesmos nomes dos indicadores do topo, sem texto técnico", async () => {
    const all = await printed(month(workspace(), GENERAL));
    expect(all).not.toContain("datas incompatíveis");
    for (const { label } of REPORT_INDICATORS.slice(0, 5)) expect(all.split(label).length, label).toBeGreaterThan(2);
    for (const old of ["Ticket/par", "Ads/par", "Variação fat."]) expect(all).not.toContain(old);
  });
});
