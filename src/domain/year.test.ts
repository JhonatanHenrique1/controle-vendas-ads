import { describe, expect, it } from "vitest";
import { buildYearSummary } from "./year";
import { GENERAL, scopedRecords, type Workspace } from "./marketplace";
import { formatMetric } from "./format";
import type { MonthlyRecord } from "./record";

const today = { year: 2026, month: 11, day: 5 };
const row = (year: number, month: number, revenueCents = 10000): MonthlyRecord => ({
  year,
  month,
  pairsSold: 10,
  revenueCents,
  adsSpendCents: 1000,
});

describe("resumo do ano", () => {
  it("mantém os 12 meses e distingue lançamento zero de mês ausente", () => {
    const summary = buildYearSummary([row(2026, 2, 0)], 2026, today);
    expect(summary.months).toHaveLength(12);
    expect(summary.months[0]!.record).toBeNull();
    expect(summary.months[1]!.record?.revenueCents).toBe(0);
    expect(summary.total.count).toBe(1);
  });

  it("soma o ano escolhido sem misturar anos nem calcular média de razões", () => {
    const summary = buildYearSummary(
      [row(2025, 1, 999999), row(2026, 1, 10000), { ...row(2026, 2, 30000), adsSpendCents: 9000, pairsSold: 30 }],
      2026,
      today,
    );
    expect(summary.total.metrics?.revenue).toEqual({ defined: true, value: { num: 40000n, den: 1n } });
    expect(formatMetric("roas", summary.total.metrics!.roas)).toBe("4,00x");
    expect(formatMetric("avgPerDay", summary.total.metrics!.avgPerDay)).toBe("0,7");
  });

  it("exclui parciais e futuros da comparação anual, preservando os totais cadastrados", () => {
    const summary = buildYearSummary(
      [
        row(2025, 1),
        row(2026, 1, 20000),
        row(2025, 10),
        { ...row(2026, 10), throughDay: 3 },
        row(2025, 11),
        { ...row(2026, 11), throughDay: 4 },
        row(2025, 12),
        row(2026, 12),
      ],
      2026,
      today,
    );
    expect(summary.total.count).toBe(4);
    expect(summary.comparableCount).toBe(1);
    expect(summary.currentComparable.metrics?.revenue).toEqual({ defined: true, value: { num: 20000n, den: 1n } });
    expect(summary.previousComparable.count).toBe(1);
  });

  it("usa só competências completas em comum e aceita ano vazio", () => {
    const records = [row(2025, 2), row(2026, 1), { ...row(2025, 3), throughDay: 2 }, row(2026, 3)];
    expect(buildYearSummary(records, 2026, today).comparableCount).toBe(0);
    expect(buildYearSummary(records, 2024, today).total.metrics).toBeNull();
  });

  it("consolida os canais do cliente e conserva a consulta por marketplace", () => {
    const base: Workspace = {
      schemaVersion: 4,
      dailyRecords: [],
      clients: [],
      marketplaces: [],
      limits: {},
      records: [
        { ...row(2026, 1, 10000), clientId: "a", marketplaceId: "meli" },
        { ...row(2026, 1, 20000), clientId: "a", marketplaceId: "shopee" },
        { ...row(2026, 1, 90000), clientId: "b", marketplaceId: "meli-b" },
      ],
    };
    expect(buildYearSummary(scopedRecords(base, "a", GENERAL), 2026, today).total.metrics?.revenue).toEqual({
      defined: true,
      value: { num: 30000n, den: 1n },
    });
    expect(buildYearSummary(scopedRecords(base, "a", "meli"), 2026, today).total.metrics?.revenue).toEqual({
      defined: true,
      value: { num: 10000n, den: 1n },
    });
  });

  it("traz cada mês comparado com o mesmo mês do ano anterior", () => {
    const summary = buildYearSummary([row(2025, 3, 20000), row(2026, 2, 10000), row(2026, 3, 30000)], 2026, today);
    expect(summary.yearAgo).toHaveLength(12);
    expect(summary.yearAgo[2]!.previousPeriod).toEqual({ year: 2025, month: 3 });
    expect(summary.yearAgo[2]!.variations?.revenue).toEqual({ available: true, tenthsOfPercent: 500n });
    expect(summary.months[2]!.variations?.revenue).toEqual({ available: true, tenthsOfPercent: 2000n });
    expect(summary.yearAgo[1]!.variations?.revenue).toEqual({ available: false, reason: "noPrevious" });
  });

  it("mês lançado antes da hora não inventa alta contra o mês em andamento", () => {
    // Novembro de 2026 tem 9 dias; dezembro de 2026 e novembro de 2027 já foram lançados cheios.
    const records = [{ ...row(2026, 11, 9000), throughDay: 9 }, row(2026, 12, 31000), row(2027, 11, 30000)];
    const day = { year: 2026, month: 11, day: 10 };
    expect(buildYearSummary(records, 2026, day).months[11]!.variations?.revenue).toEqual({
      available: false,
      reason: "noDays",
    });
    expect(buildYearSummary(records, 2027, day).yearAgo[10]!.variations?.revenue).toEqual({
      available: false,
      reason: "noDays",
    });
    // Índice não depende da quantidade de dias e continua comparável.
    expect(buildYearSummary(records, 2026, day).months[11]!.variations?.roas.available).toBe(true);
  });
});
