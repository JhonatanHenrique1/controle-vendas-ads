import { describe, expect, it } from "vitest";
import type { MonthlyRecord } from "./record";
import { storeRange } from "./consolidated";
import {
  barValue,
  ceilingFor,
  lineValue,
  revenueAdsTrend,
  storesPerMonth,
  sumByMonth,
  trendMonths,
  trendPeriods,
} from "./trend";

const TODAY = { year: 2026, month: 12, day: 14 };
const row = (
  year: number,
  month: number,
  pairsSold: number,
  revenueCents: number,
  adsSpendCents: number,
  throughDay?: number,
): MonthlyRecord => ({ year, month, pairsSold, revenueCents, adsSpendCents, ...(throughDay ? { throughDay } : {}) });

describe("evolução de faturamento e Ads", () => {
  const records = [
    row(2026, 12, 100, 1_000_000, 85_000, 10),
    row(2026, 11, 300, 3_000_000, 255_000),
    row(2026, 9, 200, 2_000_000, 92_000),
  ];

  it("devolve os meses em ordem, do mais antigo ao escolhido, com as lacunas marcadas", () => {
    const trend = revenueAdsTrend(records, { year: 2026, month: 12 }, TODAY, 6);
    expect(trend.map(m => `${m.period.month}/${m.missing ? "sem" : "ok"}`)).toEqual([
      "7/sem",
      "8/sem",
      "9/ok",
      "10/sem",
      "11/ok",
      "12/ok",
    ]);
  });

  it("Ads em % do faturamento e Ads por par saem como frações exatas", () => {
    const [, , september] = revenueAdsTrend(records, { year: 2026, month: 12 }, TODAY, 6);
    expect(september).toMatchObject({ revenueCents: 2_000_000, adsCents: 92_000, pairs: 200 });
    // 92.000 ÷ 2.000.000 = 4,6% e 92.000 ÷ 200 = R$ 4,60 por par.
    expect(lineValue(september!, "share")).toEqual({ num: 92_000n, den: 2_000_000n });
    expect(lineValue(september!, "perPair")).toEqual({ num: 92_000n, den: 200n });
  });

  it("o mês em andamento traz a projeção de fechamento pelo ritmo e é marcado como parcial", () => {
    const december = revenueAdsTrend(records, { year: 2026, month: 12 }, TODAY, 6).at(-1)!;
    expect(december.partial).toBe(true);
    // Em 10 dias: R$ 10.000 fecham em R$ 31.000, 100 pares em 310 e R$ 850 de Ads em R$ 2.635.
    expect(december.projection).toEqual({
      revenue: { num: 31_000_000n, den: 10n },
      pairs: { num: 3_100n, den: 10n },
      ads: { num: 2_635_000n, den: 10n },
      days: 10,
    });
    expect(revenueAdsTrend(records, { year: 2026, month: 11 }, TODAY, 6).at(-1)).toMatchObject({
      partial: false,
      projection: null,
    });
  });

  it("mês sem venda ou sem faturamento não inventa percentual", () => {
    const [only] = revenueAdsTrend([row(2026, 12, 0, 0, 5_000, 10)], { year: 2026, month: 12 }, TODAY, 1);
    expect([lineValue(only!, "share"), lineValue(only!, "perPair")]).toEqual([null, null]);
  });

  it("o teto só vira linha quando está na mesma unidade da curva", () => {
    expect(ceilingFor({ mode: "percent", units: 80_000 }, "share")).toEqual({ num: 80_000n, den: 1_000_000n });
    expect(ceilingFor(500, "perPair")).toEqual({ num: 500n, den: 1n });
    expect(ceilingFor(500, "share")).toBeNull();
    expect(ceilingFor({ mode: "percent", units: 80_000 }, "perPair")).toBeNull();
    expect(ceilingFor(null, "share")).toBeNull();
  });

  it("o consolidado soma as lojas mês a mês", () => {
    expect(sumByMonth([row(2026, 11, 1, 100, 10), row(2026, 11, 2, 200, 20), row(2026, 10, 5, 500, 50)])).toEqual([
      row(2026, 11, 3, 300, 30),
      row(2026, 10, 5, 500, 50),
    ]);
    // A mesma data de corte nas lojas vale para a soma; datas diferentes ficam guardadas uma a uma.
    expect(sumByMonth([row(2026, 12, 1, 100, 10, 10), row(2026, 12, 2, 200, 20, 10)])).toEqual([
      row(2026, 12, 3, 300, 30, 10),
    ]);
    expect(sumByMonth([row(2026, 12, 1, 100, 10, 10), row(2026, 12, 2, 200, 20)])).toEqual([
      { ...row(2026, 12, 3, 300, 30), partCutoffs: [10, null] },
    ]);
  });
});

describe("métricas do gráfico", () => {
  const [month] = trendMonths([row(2026, 11, 300, 3_000_000, 60_000)], [{ year: 2026, month: 11 }], TODAY);

  it("cada opção de barra e de linha sai dos mesmos totais, em fração exata", () => {
    expect(barValue(month!, "revenue")).toEqual({ num: 3_000_000n, den: 1n });
    expect(barValue(month!, "pairs")).toEqual({ num: 300n, den: 1n });
    expect(barValue(month!, "ads")).toEqual({ num: 60_000n, den: 1n });
    expect(barValue(month!, "ticket")).toEqual({ num: 3_000_000n, den: 300n });
    expect(lineValue(month!, "perPair")).toEqual({ num: 60_000n, den: 300n });
    expect(lineValue(month!, "share")).toEqual({ num: 60_000n, den: 3_000_000n });
    expect(lineValue(month!, "roas")).toEqual({ num: 3_000_000n, den: 60_000n });
    expect(lineValue(month!, "ticket")).toEqual({ num: 3_000_000n, den: 300n });
    expect(lineValue(month!, "none")).toBeNull();
  });

  it("sem gasto não existe retorno; sem pares não existe ticket; mês vazio não tem barra", () => {
    const [free, empty, missing] = trendMonths(
      [row(2026, 10, 10, 100_000, 0), row(2026, 11, 0, 0, 0)],
      [
        { year: 2026, month: 10 },
        { year: 2026, month: 11 },
        { year: 2026, month: 9 },
      ],
      TODAY,
    );
    expect(lineValue(free!, "roas")).toBeNull();
    expect(barValue(empty!, "ticket")).toBeNull();
    expect(barValue(missing!, "revenue")).toBeNull();
  });
});

describe("variação de cada mês", () => {
  const records = [
    row(2026, 12, 130, 1_300_000, 13_000, 13),
    row(2026, 11, 300, 3_000_000, 60_000),
    row(2026, 10, 200, 2_500_000, 50_000),
    row(2025, 11, 100, 1_500_000, 30_000),
  ];
  const [november, december] = trendMonths(
    records,
    [
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
    ],
    TODAY,
  );

  it("compara com o mês anterior e com o mesmo mês do ano anterior", () => {
    expect(november!.versusPrevious).toMatchObject({
      period: { year: 2026, month: 10 },
      estimate: false,
      changes: {
        revenue: { tenthsOfPercent: 200n },
        pairs: { tenthsOfPercent: 500n },
        ads: { tenthsOfPercent: 200n },
        ticket: { tenthsOfPercent: -200n },
      },
    });
    expect(november!.versusYear).toMatchObject({
      period: { year: 2025, month: 11 },
      estimate: false,
      changes: { revenue: { tenthsOfPercent: 1000n } },
    });
  });

  it("mês em andamento compara pelo ritmo diário e é estimativa; sem o outro ano, não há comparação", () => {
    // R$ 1.000 por dia agora contra R$ 1.000 por dia em novembro.
    expect(december!.versusPrevious).toMatchObject({ estimate: true, changes: { revenue: { tenthsOfPercent: 0n } } });
    expect(december!.versusYear).toBeNull();
  });

  it("diz quantas lojas havia em cada lado quando recebe a contagem", () => {
    const stores = storesPerMonth([
      { year: 2026, month: 11, marketplaceId: "a" },
      { year: 2026, month: 11, marketplaceId: "b" },
      { year: 2025, month: 11, marketplaceId: "a" },
    ]);
    const [month] = trendMonths(records, [{ year: 2026, month: 11 }], TODAY, stores);
    expect(month!.versusYear).toMatchObject({ stores: { current: 2, before: 1 } });
  });
});

describe("meses que o gráfico mostra no Consolidado", () => {
  const keys = (periods: readonly { year: number; month: number }[]) => [
    periods.length,
    `${periods[0]!.month}/${periods[0]!.year}`,
    `${periods.at(-1)!.month}/${periods.at(-1)!.year}`,
  ];
  const december = { year: 2026, month: 12 };

  it("segue a janela de vários meses e mantém 12 meses no mês e em 30 dias", () => {
    expect(keys(trendPeriods(storeRange("three", december, TODAY, [], true), december, TODAY))).toEqual([
      3,
      "9/2026",
      "11/2026",
    ]);
    expect(keys(trendPeriods(storeRange("month", december, TODAY), december, TODAY))).toEqual([
      12,
      "1/2026",
      "12/2026",
    ]);
    expect(keys(trendPeriods(storeRange("days", december, TODAY), december, TODAY))).toEqual([12, "1/2026", "12/2026"]);
  });

  it("no ano em curso não mostra os meses que ainda não chegaram", () => {
    const july = { year: 2026, month: 7, day: 10 };
    expect(keys(trendPeriods(storeRange("year", december, july), december, july))).toEqual([7, "1/2026", "7/2026"]);
  });
});

describe("base do ano anterior", () => {
  it("mês encerrado usa os totais do mesmo mês do ano anterior", () => {
    const [november] = trendMonths(
      [row(2026, 11, 300, 3_000_000, 60_000), row(2025, 11, 200, 1_800_000, 40_000)],
      [{ year: 2026, month: 11 }],
      TODAY,
    );
    expect(november!.versusYear).toMatchObject({
      estimate: false,
      base: {
        revenue: { num: 1_800_000n, den: 1n },
        pairs: { num: 200n, den: 1n },
        ads: { num: 40_000n, den: 1n },
        ticket: { num: 1_800_000n, den: 200n },
      },
    });
  });

  it("mês em andamento reduz o ano anterior aos mesmos dias", () => {
    const [december] = trendMonths(
      [row(2026, 12, 100, 1_000_000, 50_000, 10), row(2025, 12, 310, 3_100_000, 62_000)],
      [{ year: 2026, month: 12 }],
      TODAY,
    );
    const { base, estimate } = december!.versusYear!;
    // 10 de 31 dias: R$ 31.000 viram R$ 10.000, 310 pares viram 100 e R$ 620 de Ads viram R$ 200. O ticket não muda.
    expect(estimate).toBe(true);
    expect([base.revenue, base.pairs, base.ads].map(value => Number(value!.num) / Number(value!.den))).toEqual([
      1_000_000, 100, 20_000,
    ]);
    expect(base.ticket).toEqual({ num: 3_100_000n, den: 310n });
  });

  it("lojas com cortes diferentes não têm base proporcional, só o ticket", () => {
    const mixed = { ...row(2026, 12, 100, 1_000_000, 50_000), partCutoffs: [10, 5] };
    const [december] = trendMonths([mixed, row(2025, 12, 310, 3_100_000, 62_000)], [{ year: 2026, month: 12 }], TODAY);
    expect(december!.versusYear!.base).toEqual({
      revenue: null,
      pairs: null,
      ads: null,
      ticket: { num: 3_100_000n, den: 310n },
    });
  });
});
