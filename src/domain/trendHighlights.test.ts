import { describe, expect, it } from "vitest";
import type { MonthlyRecord } from "./record";
import { trendMonths } from "./trend";
import { barsAverage, trendHighlights } from "./trendHighlights";

const TODAY = { year: 2026, month: 12, day: 14 };
const row = (
  month: number,
  pairsSold: number,
  revenueCents: number,
  adsSpendCents: number,
  throughDay?: number,
): MonthlyRecord => ({
  year: 2026,
  month,
  pairsSold,
  revenueCents,
  adsSpendCents,
  ...(throughDay ? { throughDay } : {}),
});
const periods = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ year: 2026, month: from + i }));
const found = (records: MonthlyRecord[], from = 7, to = 12) =>
  Object.fromEntries(
    trendHighlights(trendMonths(records, periods(from, to), TODAY)).map(item => [
      item.id,
      [item.month.period.month, item.month.partial],
    ]),
  );

describe("recordes do período", () => {
  it("maior e menor faturamento usam só meses fechados e com venda", () => {
    expect(
      found([
        row(8, 100, 900_000, 10_000),
        row(9, 0, 0, 0),
        row(10, 100, 500_000, 10_000),
        row(11, 100, 700_000, 10_000),
        row(12, 1, 1_000, 10, 13),
      ]),
    ).toMatchObject({ topRevenue: [8, false], lowRevenue: [10, false] });
  });

  it("o mês em andamento concorre só em Ads por par", () => {
    const records = [row(10, 100, 500_000, 20_000), row(11, 100, 700_000, 30_000), row(12, 100, 9_000_000, 10_000, 13)];
    expect(found(records)).toEqual({
      topRevenue: [11, false],
      lowRevenue: [10, false],
      bestAds: [12, true],
      worstAds: [11, false],
    });
  });

  it("mês sem gasto em Ads não é o mais eficiente", () => {
    expect(
      found([row(9, 100, 500_000, 0), row(10, 100, 500_000, 20_000), row(11, 100, 700_000, 30_000)]),
    ).toMatchObject({ bestAds: [10, false], worstAds: [11, false] });
  });

  it("mês encerrado lançado só em parte não vira o menor faturamento, mas pode ser o maior", () => {
    expect(
      found([row(9, 100, 500_000, 10_000), row(10, 100, 100_000, 10_000, 5), row(11, 100, 700_000, 10_000)]),
    ).toMatchObject({ topRevenue: [11, false], lowRevenue: [9, false] });
    expect(
      found([row(9, 100, 500_000, 10_000), row(10, 100, 900_000, 10_000, 5), row(11, 100, 700_000, 10_000)]),
    ).toMatchObject({ topRevenue: [10, false], lowRevenue: [9, false] });
  });

  it("no empate vale o mês mais recente", () => {
    expect(
      found([row(8, 100, 900_000, 10_000), row(10, 100, 900_000, 10_000), row(11, 100, 500_000, 20_000)]),
    ).toMatchObject({ topRevenue: [10, false], bestAds: [10, false] });
  });

  it("com um mês só não há recorde", () => {
    expect(found([row(11, 100, 700_000, 30_000)])).toEqual({});
  });
});

describe("média do período", () => {
  const months = trendMonths(
    [row(10, 100, 500_000, 20_000), row(11, 300, 900_000, 30_000), row(12, 1, 1, 1, 13)],
    periods(9, 12),
    TODAY,
  );

  it("divide pelos meses fechados com lançamento", () => {
    expect(barsAverage(months, "revenue")).toEqual({ value: { num: 1_400_000n, den: 2n }, months: 2 });
    expect(barsAverage(months, "pairs")).toEqual({ value: { num: 400n, den: 2n }, months: 2 });
  });

  it("no ticket usa os totais, não a média dos tickets", () => {
    expect(barsAverage(months, "ticket")).toEqual({ value: { num: 1_400_000n, den: 400n }, months: 2 });
  });

  it("não existe com um mês fechado só", () => {
    expect(barsAverage(months.slice(2), "revenue")).toBeNull();
  });
});
