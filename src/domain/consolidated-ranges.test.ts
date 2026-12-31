import { describe, expect, it } from "vitest";
import { compareStoreTotals, consolidateRange, monthlySlices, previousStoreRange, storeRange } from "./consolidated";
import { buildMonthView, compareMetrics, variationTone, type MetricChanges } from "./metrics";
import type { Workspace, MarketRecord } from "./marketplace";
import { formatMetric } from "./format";
import { buildMonthProjection } from "./projection";
import { periodKey } from "./period";
import { ratio } from "./ratio";

const today = { year: 2026, month: 11, day: 6 };
const october = { year: 2026, month: 10 };
const stores = new Set(["a", "b"]);
const record = (
  marketplaceId: string,
  month: number,
  pairsSold = 310,
  revenueCents = 310_000,
  adsSpendCents = 31_000,
): MarketRecord => ({
  year: 2026,
  month,
  clientId: marketplaceId,
  marketplaceId,
  pairsSold,
  revenueCents,
  adsSpendCents,
});
const workspace = (records: MarketRecord[]): Workspace => ({
  schemaVersion: 4,
  clients: [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ],
  marketplaces: [
    { id: "a", clientId: "a", name: "Loja", kind: "marketplace" },
    { id: "b", clientId: "b", name: "Loja", kind: "marketplace" },
  ],
  records,
  dailyRecords: [],
  limits: {},
});
const metric = (num: bigint, den = 1n) => ({ defined: true as const, value: ratio(num, den) });
const delta = (value: bigint) => ({ available: true as const, tenthsOfPercent: value });

describe("intervalos e comparação do consolidado", () => {
  it("gera seis meses na virada do ano e o intervalo anterior sem sobreposição", () => {
    const range = storeRange("six", { year: 2026, month: 2 }, today);
    expect(range.kind).toBe("months");
    if (range.kind !== "months") throw Error("intervalo incorreto");
    expect(range.months.map(periodKey)).toEqual(["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(previousStoreRange(range)).toEqual({
      kind: "months",
      months: [
        { year: 2025, month: 3 },
        { year: 2025, month: 4 },
        { year: 2025, month: 5 },
        { year: 2025, month: 6 },
        { year: 2025, month: 7 },
        { year: 2025, month: 8 },
      ],
    });
    expect(monthlySlices(range)).toHaveLength(6);
  });

  it("o ano inteiro tem janeiro a dezembro e compara com o ano anterior", () => {
    const range = storeRange("year", october, today);
    if (range.kind !== "months") throw Error("intervalo incorreto");
    expect(range.months).toHaveLength(12);
    expect(range.months[0]).toEqual({ year: 2026, month: 1 });
    expect(range.months[11]).toEqual({ year: 2026, month: 12 });
    const previous = previousStoreRange(range);
    if (previous.kind !== "months") throw Error("intervalo incorreto");
    expect(previous.months.map(m => m.year)).toEqual(Array(12).fill(2025));
  });

  it("30 dias inclui hoje, respeita fevereiro bissexto e separa os meses", () => {
    const range = storeRange("days", october, { year: 2028, month: 3, day: 1 });
    expect(range).toEqual({ kind: "days", start: "2028-02-01", end: "2028-03-01" });
    expect(previousStoreRange(range)).toEqual({ kind: "days", start: "2028-01-02", end: "2028-01-31" });
    expect(monthlySlices(range)).toEqual([
      { period: { year: 2028, month: 2 }, range: { kind: "days", start: "2028-02-01", end: "2028-02-29" } },
      { period: { year: 2028, month: 3 }, range: { kind: "days", start: "2028-03-01", end: "2028-03-01" } },
    ]);
  });

  it("soma vários meses e clientes em centavos exatos e conta os dias uma vez", () => {
    const base = workspace([record("a", 9), record("b", 9), record("a", 10), record("b", 10)]);
    const range = storeRange("six", october, today);
    const result = consolidateRange(base, stores, range, today);
    expect(result.commonDays).toBe(61);
    expect(result.rows.size).toBe(2);
    expect(result.totals?.revenue).toEqual(metric(1_240_000n));
    expect(result.totals?.revenuePerDay).toEqual(metric(1_240_000n, 61n));
    expect(result.averages?.revenue).toEqual(metric(1_240_000n, 2n));
    expect(result.totals?.roas).toEqual(metric(1_240_000n, 124_000n));
  });

  it("coberturas mensais diferentes preservam os totais e somam ritmos individuais", () => {
    const base = workspace([record("a", 9), record("b", 9), record("a", 10)]);
    const result = consolidateRange(base, stores, storeRange("six", october, today), today);
    expect(result.totals?.pairs).toEqual(metric(930n));
    expect(result.commonDays).toBeNull();
    expect(formatMetric("avgPerDay", result.totals!.avgPerDay)).toBe("20,5");
    expect(formatMetric("revenue", result.totals!.revenuePerDay)).toContain("204,97");
    expect(result.dailyBasis).toBe("perStore");
    expect(result.dailyStoreCount).toBe(2);
    expect(result.rows.get("a")?.days).toBe(61);
    expect(result.rows.get("b")?.days).toBe(30);
  });

  it("comparações de mês parcial usam o ritmo diário e razões sobre totais", () => {
    const base = workspace([
      { ...record("a", 11, 100, 100_000, 10_000), throughDay: 5 },
      record("a", 10, 620, 620_000, 62_000),
    ]);
    const current = consolidateRange(base, stores, storeRange("month", today, today), today);
    const previous = consolidateRange(base, stores, storeRange("month", october, today), today);
    const comparison = compareStoreTotals(current.combined, previous.combined);
    expect(comparison?.estimate).toBe(true);
    expect(comparison?.changes.revenue).toEqual(delta(0n));
    expect(comparison?.changes.pairs).toEqual(delta(0n));
    expect(comparison?.changes.roas).toEqual(delta(0n));
  });

  it("não pula lacunas e não compara janelas com cobertura diferente", () => {
    const base = workspace([record("a", 10), record("a", 8)]);
    const currentRange = storeRange("month", october, today);
    const current = consolidateRange(base, stores, currentRange, today);
    const previous = consolidateRange(base, stores, previousStoreRange(currentRange), today);
    expect(compareStoreTotals(current.combined, previous.combined)).toBeNull();
    const wide = consolidateRange(base, stores, storeRange("six", october, today), today);
    expect(compareStoreTotals(wide.combined, current.combined)).toBeNull();
  });

  it("30 dias usa somente diários, não duplica meses nem altera a base", () => {
    const base = workspace([record("a", 10, 900)]);
    base.dailyRecords = [
      { clientId: "a", marketplaceId: "a", date: "2026-10-08", pairsSold: 2, revenueCents: 200, adsSpendCents: 20 },
      { clientId: "a", marketplaceId: "a", date: "2026-11-06", pairsSold: 3, revenueCents: 300, adsSpendCents: 30 },
      { clientId: "a", marketplaceId: "a", date: "2026-10-07", pairsSold: 99, revenueCents: 9900, adsSpendCents: 0 },
      { clientId: "b", marketplaceId: "b", date: "2026-11-06", pairsSold: 7, revenueCents: 700, adsSpendCents: 0 },
    ];
    const original = JSON.stringify(base);
    const result = consolidateRange(base, new Set(["a"]), storeRange("days", october, today), today);
    expect(result.totals?.pairs).toEqual(metric(5n));
    expect(result.commonDays).toBe(2);
    expect(formatMetric("revenue", result.totals!.revenuePerDay)).toContain("2,50");
    expect(JSON.stringify(base)).toBe(original);
    const combined = consolidateRange(base, stores, storeRange("days", october, today), today);
    expect(combined.commonDays).toBeNull();
    expect(combined.totals?.pairs).toEqual(metric(12n));
    expect(formatMetric("avgPerDay", combined.totals!.avgPerDay)).toBe("9,5");
    expect(combined.dailyStoreCount).toBe(2);
  });

  it("mostra ritmos disponíveis sem tratar uma loja sem dias válidos como zero", () => {
    const base = workspace([{ ...record("a", 11, 100, 10_000, 1_000), throughDay: 5 }, record("b", 12)]);
    const result = consolidateRange(base, stores, storeRange("year", today, today), today);
    expect(result.dailyStoreCount).toBe(1);
    expect(result.rows.size).toBe(2);
    expect(result.dailyBasis).toBe("perStore");
    expect(formatMetric("avgPerDay", result.totals!.avgPerDay)).toBe("20,0");
    expect(formatMetric("revenue", result.totals!.revenuePerDay)).toContain("20,00");
    expect(formatMetric("ads", result.totals!.adsPerDay)).toContain("2,00");
  });

  it("sem dias válidos mantém médias indefinidas e sem lançamentos não inventa zeros", () => {
    const base = workspace([record("a", 12)]);
    const future = consolidateRange(base, stores, storeRange("year", today, today), today);
    expect(future.dailyStoreCount).toBe(0);
    expect(future.totals?.avgPerDay.defined).toBe(false);
    const empty = consolidateRange(base, new Set(), storeRange("year", today, today), today);
    expect(empty.totals).toBeNull();
    expect(empty.dailyStoreCount).toBe(0);
  });

  it("mantém somas acima do limite seguro de Number exatas", () => {
    const base = workspace([record("a", 10), record("b", 10)]);
    base.records = Array.from({ length: 100 }, (_, i) => ({
      ...record(String(i), 10),
      revenueCents: 99_999_999_999_999,
    }));
    const result = consolidateRange(
      base,
      new Set(base.records.map(row => row.marketplaceId)),
      storeRange("month", october, today),
      today,
    );
    expect(result.totals?.revenue).toEqual(metric(9_999_999_999_999_900n));
  });
});

describe("cor de Ads pelo resultado conjunto", () => {
  it.each([
    [200n, 300n, -100n, "favorable"],
    [-200n, 300n, -100n, "favorable"],
    [200n, -300n, 100n, "unfavorable"],
    [-200n, -300n, 100n, "unfavorable"],
    [200n, 300n, 100n, "neutral"],
    [200n, -300n, -100n, "neutral"],
    [200n, 0n, 0n, "neutral"],
    [0n, 300n, -100n, "neutral"],
  ] as const)("Ads %s, ROAS %s, custo/par %s = %s", (ads, roas, cost, expected) => {
    expect(variationTone("ads", ads, { roas: delta(roas), adsPerPair: delta(cost) })).toBe(expected);
  });

  it("base ausente, zero ou indefinida permanece neutra", () => {
    const missing: MetricChanges = { roas: { available: false, reason: "previousZero" }, adsPerPair: delta(-200n) };
    expect(variationTone("ads", 100n, missing)).toBe("neutral");
    expect(variationTone("ads", 100n)).toBe("neutral");
  });

  it("meses e projeção usam o mesmo contexto de eficiência", () => {
    const base = workspace([
      { ...record("a", 11, 100, 200_000, 12_000), throughDay: 5 },
      record("a", 10, 310, 310_000, 62_000),
    ]);
    const view = buildMonthView(base.records, today, today);
    const ads = view.variations!.ads;
    expect(ads.available && variationTone("ads", ads.tenthsOfPercent, view.variations)).toBe("favorable");
    const projection = buildMonthProjection(base.records, today, today)!;
    expect(projection.previousEfficiency).toEqual(
      compareMetrics(view.metrics, buildMonthView(base.records, october, today).metrics),
    );
    expect(projection.historyEfficiency?.roas?.available).toBe(true);
  });
});
