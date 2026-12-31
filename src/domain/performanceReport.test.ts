import { describe, expect, it } from "vitest";
import { GENERAL, type Workspace } from "./marketplace";
import {
  buildPerformanceReport,
  missingMarkets,
  oneSidedNote,
  reportFilePeriod,
  type ReportMode,
} from "./performanceReport";
import { ratio } from "./ratio";

const today = { year: 2026, month: 11, day: 10 };
const record = (year: number, month: number, pairsSold = 10, revenueCents = 10000, marketplaceId = "a") => ({
  clientId: "one",
  marketplaceId,
  year,
  month,
  pairsSold,
  revenueCents,
  adsSpendCents: 1000,
});
function workspace(): Workspace {
  return {
    schemaVersion: 4,
    clients: [
      { id: "one", name: "Loja um" },
      { id: "two", name: "Outra loja" },
    ],
    marketplaces: [
      { id: "a", clientId: "one", name: "Shopee", kind: "marketplace" },
      { id: "b", clientId: "one", name: "Mercado Livre", kind: "marketplace" },
      { id: "other", clientId: "two", name: "Shopee", kind: "marketplace" },
    ],
    records: [
      record(2025, 9),
      record(2025, 10),
      record(2026, 9),
      record(2026, 10),
      record(2026, 10, 90, 180000, "b"),
      { ...record(2026, 11, 20, 20000), throughDay: 9 },
      { ...record(2026, 10, 1000, 99999999, "other"), clientId: "two" },
    ],
    limits: {},
    dailyRecords: [],
  };
}

describe("relatório mensal e anual", () => {
  it("isola cliente e canal e calcula ticket por totais ponderados", () => {
    const base = workspace();
    const general = buildPerformanceReport(
      base,
      "one",
      GENERAL,
      { kind: "month", period: { year: 2026, month: 10 } },
      today,
    );
    expect(general.values.ticketPerPair).toEqual({ defined: true, value: ratio(190000, 100) });
    const market = buildPerformanceReport(base, "one", "a", general.mode, today);
    expect(market.values.revenue).toEqual({ defined: true, value: ratio(10000) });
    expect(market.markets).toHaveLength(1);
    expect(general.markets).toHaveLength(2);
    expect(general.months).toHaveLength(6);
  });
  it("não modifica a base e não lê lançamentos diários como mensais", () => {
    const base = workspace();
    base.dailyRecords.push({
      clientId: "one",
      marketplaceId: "a",
      date: "2026-10-01",
      pairsSold: 999,
      revenueCents: 999999,
      adsSpendCents: 0,
    });
    const before = JSON.stringify(base);
    const report = buildPerformanceReport(
      base,
      "one",
      "a",
      { kind: "month", period: { year: 2026, month: 10 } },
      today,
    );
    expect(report.values.pairs).toEqual({ defined: true, value: ratio(10) });
    expect(JSON.stringify(base)).toBe(before);
  });
  it("mantém os 12 meses, ausência e parcial, comparando anos em meses completos comuns", () => {
    const report = buildPerformanceReport(workspace(), "one", "a", { kind: "year", year: 2026 }, today);
    expect(report.months).toHaveLength(12);
    expect(report.months[0]!.present).toBe(false);
    expect(report.months[10]!.partial).toBe(true);
    expect(report.months[11]!.present).toBe(false);
    expect(report.comparableCount).toBe(2);
    expect(report.changes.revenue).toEqual({ available: true, tenthsOfPercent: 0n });
    expect(report.values.revenue).toEqual({ defined: true, value: ratio(40000) });
  });
  it("não pula lacunas para gerar variação e reconhece dezembro do ano anterior", () => {
    const base = workspace();
    base.records = [record(2025, 12), record(2026, 1, 20, 20000), record(2026, 3)];
    const report = buildPerformanceReport(base, "one", "a", { kind: "year", year: 2026 }, today);
    expect(report.months[0]!.changes.revenue).toEqual({ available: true, tenthsOfPercent: 1000n });
    expect(report.months[2]!.changes.revenue.available).toBe(false);
  });
  it("ticket continua definido com cortes diferentes e médias diárias ficam indisponíveis", () => {
    const base = workspace();
    base.records = [
      { ...record(2026, 11), throughDay: 3 },
      { ...record(2026, 11, 20, 20000, "b"), throughDay: 4 },
    ];
    const report = buildPerformanceReport(
      base,
      "one",
      GENERAL,
      { kind: "month", period: { year: 2026, month: 11 } },
      today,
    );
    expect(report.values.ticketPerPair).toEqual({ defined: true, value: ratio(30000, 30) });
    expect(report.values.revenuePerDay?.defined).toBe(false);
    expect(report.coverage).toContain("corte diferentes");
  });
  it("recusa cliente, marketplace e período sem registros", () => {
    expect(() => buildPerformanceReport(workspace(), "missing", GENERAL, { kind: "year", year: 2026 }, today)).toThrow(
      "cliente",
    );
    expect(() => buildPerformanceReport(workspace(), "one", "other", { kind: "year", year: 2026 }, today)).toThrow(
      "marketplace",
    );
    expect(() =>
      buildPerformanceReport(workspace(), "one", "a", { kind: "month", period: { year: 2024, month: 10 } }, today),
    ).toThrow("Salve");
  });
  it("marca estimativa somente nos marketplaces que possuem comparação parcial", () => {
    const base = workspace();
    base.records = [
      record(2026, 9),
      record(2026, 9, 10, 10000, "b"),
      { ...record(2026, 10), throughDay: 3 },
      record(2026, 10, 20, 20000, "b"),
    ];
    const report = buildPerformanceReport(
      base,
      "one",
      GENERAL,
      { kind: "month", period: { year: 2026, month: 10 } },
      today,
    );
    expect(report.estimate).toBe(true);
    expect(report.markets.find(m => m.id === "a")!.estimate).toBe(true);
    expect(report.markets.find(m => m.id === "b")!.estimate).toBe(false);
  });

  it("compara cada mês com o mês anterior e com o mesmo mês do ano anterior no total de todos os marketplaces", () => {
    const base = workspace();
    base.records = [
      record(2025, 2, 10, 10000),
      record(2025, 2, 10, 30000, "b"),
      record(2026, 1, 10, 20000),
      record(2026, 1, 10, 30000, "b"),
      record(2026, 2, 30, 35000),
      record(2026, 2, 10, 25000, "b"),
    ];
    const february = buildPerformanceReport(base, "one", GENERAL, { kind: "year", year: 2026 }, today).months[1]!;
    // 600 contra 500 em janeiro de 2026 e contra 400 em fevereiro de 2025.
    expect(february.changes.revenue).toEqual({ available: true, tenthsOfPercent: 200n });
    expect(february.yearAgo.changes.revenue).toEqual({ available: true, tenthsOfPercent: 500n });
    expect(february.yearAgo.changes.pairs).toEqual({ available: true, tenthsOfPercent: 1000n });
    expect(february.yearAgo.values.revenue).toEqual({ defined: true, value: ratio(40000) });
    // Ticket 15,00 contra 20,00: compara as razões, não os totais.
    expect(february.yearAgo.changes.ticketPerPair).toEqual({ available: true, tenthsOfPercent: -250n });
  });
  it("sem lançamento no ano anterior não inventa variação anual", () => {
    const base = workspace();
    base.records = [record(2026, 1), record(2026, 2, 20, 20000)];
    const report = buildPerformanceReport(base, "one", "a", { kind: "year", year: 2026 }, today);
    expect(report.months[1]!.changes.revenue).toEqual({ available: true, tenthsOfPercent: 1000n });
    expect(report.months[1]!.yearAgo.changes.revenue).toEqual({ available: false, reason: "noPrevious" });
    expect(report.months[1]!.yearAgo.values.revenue).toBeNull();
    expect(report.months[4]!.yearAgo.changes.revenue.available).toBe(false);
  });
  it("mês parcial compara com o ano anterior pelo ritmo diário e marca a estimativa só desse lado", () => {
    const base = workspace();
    base.records = [
      record(2025, 11, 30, 30000),
      { ...record(2026, 10, 10, 10000), throughDay: 10 },
      { ...record(2026, 11, 18, 18000), throughDay: 9 },
    ];
    const report = buildPerformanceReport(base, "one", "a", { kind: "year", year: 2026 }, today);
    const november = report.months[10]!;
    // 9 de 30 dias de novembro de 2025 = 90,00; 180,00 é o dobro.
    expect(november.yearAgo.changes.revenue).toEqual({ available: true, tenthsOfPercent: 1000n });
    expect(november.yearAgo.estimate).toBe(true);
    // Razões não dependem dos dias e são comparadas direto.
    expect(november.yearAgo.changes.ticketPerPair).toEqual({ available: true, tenthsOfPercent: 0n });
    base.records = [record(2025, 10), { ...record(2026, 9), throughDay: 5 }, record(2026, 10)];
    const october = buildPerformanceReport(base, "one", "a", { kind: "year", year: 2026 }, today).months[9]!;
    expect(october.estimate).toBe(true);
    expect(october.yearAgo.estimate).toBe(false);
  });
  it("aponta o marketplace com venda em só um dos lados da comparação", () => {
    const base = workspace();
    base.records = [
      record(2025, 1),
      record(2025, 2),
      record(2025, 2, 0, 0, "b"),
      record(2026, 1),
      record(2026, 1, 5, 5000, "b"),
      record(2026, 2),
      record(2026, 2, 5, 5000, "b"),
      record(2026, 3),
    ];
    base.records = base.records.map(row => (row.pairsSold === 0 ? { ...row, adsSpendCents: 0 } : row));
    const report = buildPerformanceReport(base, "one", GENERAL, { kind: "year", year: 2026 }, today);
    expect(report.months[0]!.yearAgo.oneSided).toEqual([
      { id: "b", name: "Mercado Livre", side: "entered", share: ratio(5000, 15000) },
    ]);
    // Zero lançado é informação, não ausência: fevereiro de 2025 tem os dois marketplaces.
    expect(report.months[1]!.yearAgo.oneSided).toEqual([]);
    expect(report.months[1]!.oneSided).toEqual([]);
    expect(report.months[2]!.oneSided).toEqual([
      { id: "b", name: "Mercado Livre", side: "missing", share: ratio(5000, 15000) },
    ]);
    // Sem o outro lado inteiro não há comparação a ressalvar.
    expect(report.months[2]!.yearAgo.oneSided).toEqual([]);
    expect(
      buildPerformanceReport(base, "one", "a", { kind: "year", year: 2026 }, today).months[0]!.yearAgo.oneSided,
    ).toEqual([]);
  });
  it("lançamentos anteriores guardam o total do mês e não contam como marketplace ausente", () => {
    const base = workspace();
    base.marketplaces.push({ id: "old", clientId: "one", name: "Não separado", kind: "legacy" });
    base.records = [record(2025, 1, 10, 10000, "old"), record(2026, 1), record(2026, 1, 5, 5000, "b")];
    const report = buildPerformanceReport(base, "one", GENERAL, { kind: "year", year: 2026 }, today);
    expect(report.months[0]!.yearAgo.changes.revenue).toEqual({ available: true, tenthsOfPercent: 500n });
    expect(report.months[0]!.yearAgo.oneSided).toEqual([]);
  });
  it("no relatório anual, mês futuro lançado não é comparado com o mês em andamento", () => {
    const base = workspace();
    base.records.push(record(2026, 12, 60, 60000));
    const december = buildPerformanceReport(base, "one", GENERAL, { kind: "year", year: 2026 }, today).months[11]!;
    expect(december.changes.revenue).toEqual({ available: false, reason: "noDays" });
    expect(december.changes.pairs.available).toBe(false);
    expect(december.changes.ticketPerPair.available).toBe(true);
    // O mensal continua como antes: a tela explica que o mês pode estar incompleto.
    const month = buildPerformanceReport(
      base,
      "one",
      GENERAL,
      { kind: "month", period: { year: 2026, month: 12 } },
      today,
    );
    expect(month.changes.revenue.available).toBe(true);
  });
});

describe("mês parcial no cabeçalho e no nome do arquivo", () => {
  const november = { kind: "month", period: { year: 2026, month: 11 } } as const;
  const october = { kind: "month", period: { year: 2026, month: 10 } } as const;
  const names = (records: Workspace["records"], mode: ReportMode) => {
    const report = buildPerformanceReport({ ...workspace(), records }, "one", GENERAL, mode, today);
    return [report.periodLabel, reportFilePeriod(report)];
  };
  it("mês completo e ano continuam como eram", () => {
    expect(names([record(2026, 10)], october)).toEqual(["Outubro 2026", "2026-10"]);
    expect(names([{ ...record(2026, 11), throughDay: 9 }], { kind: "year", year: 2026 })).toEqual([
      "Ano de 2026",
      "2026",
    ]);
  });
  it("mostra até que dia valem os totais, também no mês encerrado salvo pela metade", () => {
    expect(names([{ ...record(2026, 11), throughDay: 9 }], november)).toEqual([
      "Novembro 2026, até 09/11",
      "2026-11-parcial-ate-09",
    ]);
    expect(names([{ ...record(2026, 10), throughDay: 13 }], october)).toEqual([
      "Outubro 2026, até 13/10",
      "2026-10-parcial-ate-13",
    ]);
  });
  it("sem uma data única salva, diz só que é parcial", () => {
    expect(names([record(2026, 11)], november)).toEqual(["Novembro 2026, parcial", "2026-11-parcial"]);
    expect(
      names(
        [
          { ...record(2026, 11), throughDay: 3 },
          { ...record(2026, 11, 10, 10000, "b"), throughDay: 4 },
        ],
        november,
      ),
    ).toEqual(["Novembro 2026, parcial (datas diferentes por canal)", "2026-11-parcial"]);
  });
});

describe("marketplace lançado em só um dos dois meses", () => {
  const october = { year: 2026, month: 10 };
  const base = (records: Workspace["records"]): Workspace => ({ ...workspace(), records });
  const note = (records: Workspace["records"]) => {
    const report = buildPerformanceReport(base(records), "one", GENERAL, { kind: "month", period: october }, today);
    return oneSidedNote(report.months.at(-1)!);
  };
  it("explica a falta e a entrada com o peso no faturamento", () => {
    expect(note([record(2026, 9, 10, 30000), record(2026, 9, 10, 10000, "b"), record(2026, 10)])).toBe(
      "As variações incluem a falta de Mercado Livre, sem lançamento em outubro (25,0% do faturamento de setembro).",
    );
    expect(note([record(2026, 9), record(2026, 10, 10, 30000), record(2026, 10, 10, 10000, "b")])).toBe(
      "As variações incluem a entrada de Mercado Livre, sem lançamento em setembro (25,0% do faturamento de outubro).",
    );
    expect(note([record(2026, 9), record(2026, 10, 10, 30000, "b")])).toBe(
      "As variações incluem a falta de Shopee, sem lançamento em outubro (100,0% do faturamento de setembro), e a entrada de Mercado Livre, sem lançamento em setembro (100,0% do faturamento de outubro).",
    );
  });
  it("um canal com menos de 1% do faturamento não vira aviso, e os dois lados iguais também não", () => {
    expect(note([record(2026, 9, 10, 99_700), record(2026, 9, 1, 300, "b"), record(2026, 10)])).toBe("");
    expect(note([record(2026, 9, 10, 98_900), record(2026, 9, 1, 1_100, "b"), record(2026, 10)])).toContain(
      "(1,1% do faturamento de setembro)",
    );
    expect(note([record(2026, 9), record(2026, 10)])).toBe("");
  });
  it("antes de gerar, aponta qualquer canal que vendeu no mês anterior e ainda não foi lançado", () => {
    const missing = (records: Workspace["records"]) =>
      missingMarkets(base(records), "one", october).map(item => item.id);
    expect(missing([record(2026, 9), record(2026, 9, 1, 10, "b"), record(2026, 10)])).toEqual(["b"]);
    // Um canal que só entrou agora, ou que no mês anterior não vendeu, não tem o que lançar.
    expect(missing([record(2026, 9), record(2026, 10), record(2026, 10, 5, 5000, "b")])).toEqual([]);
    expect(missing([record(2026, 9), record(2026, 9, 0, 0, "b"), record(2026, 10)])).toEqual([]);
    expect(missing([record(2026, 9), record(2026, 9, 5, 5000, "b")])).toEqual([]);
  });
});
