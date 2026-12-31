import { describe, expect, it } from "vitest";
import { formatAverage, formatMoneyRatio, formatPairs, formatVariation } from "./format";
import { buildMonthProjection } from "./projection";
import { roundScaled } from "./ratio";
import type { MonthlyRecord } from "./record";

const NOV = { year: 2026, month: 11 };
const TODAY = { ...NOV, day: 4 };
const record: MonthlyRecord = { ...NOV, pairsSold: 150, revenueCents: 900_000, adsSpendCents: 90_000 };
const OCT: MonthlyRecord = { ...record, month: 10, pairsSold: 1_550, revenueCents: 9_300_000, adsSpendCents: 930_000 };

describe("projeção do fechamento mensal", () => {
  it("4/11: divide os acumulados por 3 dias encerrados e projeta 30 dias", () => {
    const result = buildMonthProjection([record, OCT], NOV, TODAY)!;
    expect(result).toMatchObject({ elapsedDays: 3, totalDays: 30, through: "03/11", unavailable: null });
    const metrics = result.metrics!;
    expect(formatPairs(roundScaled(metrics.pairs.closing, 0))).toBe("1.500");
    expect(formatAverage(metrics.pairs.daily)).toBe("50,0");
    expect(formatMoneyRatio(metrics.revenue.daily)).toContain("3.000,00");
    expect(formatMoneyRatio(metrics.revenue.closing)).toContain("90.000,00");
    expect(formatMoneyRatio(metrics.ads.daily)).toContain("300,00");
    expect(formatMoneyRatio(metrics.ads.closing)).toContain("9.000,00");
  });

  it.each([
    [2026, 1, 31],
    [2026, 4, 30],
    [2026, 2, 28],
    [2028, 2, 29],
    [2000, 2, 29],
    [1900, 2, 28],
  ])("respeita %i/%i com %i dias, inclusive anos bissextos", (year, month, days) => {
    const period = { year, month };
    const result = buildMonthProjection([{ ...record, ...period }], period, { ...period, day: 4 })!;
    expect(roundScaled(result.metrics!.pairs.closing, 0)).toBe(BigInt(50 * days));
  });

  it("ritmos iguais em meses de 30 e 31 dias são neutros", () => {
    const metrics = buildMonthProjection([record, OCT], NOV, TODAY)!.metrics!;
    for (const metric of Object.values(metrics)) {
      expect(metric.versusPrevious).toEqual({ available: true, tenthsOfPercent: 0n });
    }
  });

  it("histórico usa a soma dos totais dividida pela soma dos dias, não média de totais mensais", () => {
    const SEP = { ...OCT, month: 9, pairsSold: 600 };
    const result = buildMonthProjection([record, OCT, SEP], NOV, TODAY)!;
    expect(result).toMatchObject({ historyMonths: 2, historyDays: 61 });
    const comparison = result.metrics!.pairs.versusHistory;
    expect(comparison.available && formatVariation(comparison.tenthsOfPercent)).toBe("+41,9%");
  });

  it("sem outubro não usa setembro como mês anterior; setembro ainda entra no histórico", () => {
    const result = buildMonthProjection([record, { ...OCT, month: 9 }], NOV, TODAY)!;
    expect(result.metrics!.pairs.versusPrevious).toEqual({ available: false, reason: "noPrevious" });
    expect(result.metrics!.pairs.versusHistory.available).toBe(true);
  });

  it("janeiro compara com dezembro do ano anterior", () => {
    const period = { year: 2027, month: 1 };
    const result = buildMonthProjection(
      [
        { ...record, ...period },
        { ...OCT, month: 12 },
      ],
      period,
      { ...period, day: 4 },
    )!;
    expect(result.previousPeriod).toEqual({ year: 2026, month: 12 });
    expect(result.metrics!.pairs.versusPrevious.available).toBe(true);
  });

  it("sem mês salvo não considera campos vazios como zero", () => {
    expect(buildMonthProjection([OCT], NOV, TODAY)).toMatchObject({ metrics: null, unavailable: "noRecord" });
  });

  it("dia 1 não divide por zero nem calcula projeção sem dias encerrados", () => {
    expect(buildMonthProjection([record], NOV, { ...NOV, day: 1 })).toMatchObject({
      metrics: null,
      unavailable: "noDays",
    });
  });

  it("zero informado gera projeção zero e -100% contra uma base positiva", () => {
    const result = buildMonthProjection([{ ...record, pairsSold: 0 }, OCT], NOV, TODAY)!;
    expect(roundScaled(result.metrics!.pairs.closing, 0)).toBe(0n);
    expect(result.metrics!.pairs.versusPrevious).toEqual({ available: true, tenthsOfPercent: -1000n });
  });

  it("base anterior zero oculta a variação, mantendo a projeção", () => {
    const result = buildMonthProjection([record, { ...OCT, pairsSold: 0 }], NOV, TODAY)!;
    expect(result.metrics!.pairs.versusPrevious).toEqual({ available: false, reason: "previousZero" });
    expect(result.metrics!.pairs.versusHistory).toEqual({ available: false, reason: "previousZero" });
  });

  it("não projeta meses encerrados nem futuros", () => {
    expect(buildMonthProjection([OCT], OCT, TODAY)).toBeNull();
    expect(buildMonthProjection([record], { ...NOV, month: 12 }, TODAY)).toBeNull();
  });

  it("ignora futuros, respeita o cliente e não altera registros persistidos", () => {
    const entries = [
      { ...record, clientId: "a" },
      { ...OCT, clientId: "a" },
      { ...OCT, clientId: "b", pairsSold: 1 },
      { ...OCT, clientId: "a", year: 2027 },
    ];
    const before = JSON.stringify(entries);
    const result = buildMonthProjection(
      entries.filter(entry => entry.clientId === "a"),
      NOV,
      TODAY,
    )!;
    expect(result.historyMonths).toBe(1);
    expect(result.metrics!.pairs.versusPrevious).toEqual({ available: true, tenthsOfPercent: 0n });
    expect(JSON.stringify(entries)).toBe(before);
  });

  it("não arredonda a média antes de multiplicar pelos dias do mês", () => {
    const result = buildMonthProjection([{ ...record, pairsSold: 1 }], NOV, { ...NOV, day: 8 })!;
    expect(result.metrics!.pairs.closing).toEqual({ num: 30n, den: 7n });
  });

  it("usa BigInt para somas históricas e projeções acima do limite de inteiro seguro", () => {
    const records = Array.from({ length: 120 }, (_, i) => ({
      ...OCT,
      year: 2000 + Math.floor(i / 12),
      month: (i % 12) + 1,
      revenueCents: 99_999_999_999_999,
    }));
    const result = buildMonthProjection([{ ...record, revenueCents: 99_999_999_999_999 }, ...records], NOV, {
      ...NOV,
      day: 2,
    })!;
    expect(result.historyMonths).toBe(120);
    expect(roundScaled(result.metrics!.revenue.closing, 0)).toBe(2_999_999_999_999_970n);
    expect(result.metrics!.revenue.versusHistory.available).toBe(true);
  });
});
