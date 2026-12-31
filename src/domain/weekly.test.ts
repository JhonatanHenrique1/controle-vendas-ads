import { describe, expect, it } from "vitest";
import { emptyWorkspace, newMarketplaces } from "../storage/workspaceFormat";
import {
  buildWeeklySummary,
  compareWeekRows,
  dailyMoney,
  isDailyRecord,
  isIsoDay,
  shiftDay,
  summarizeWeekRows,
  weekDates,
  weekStart,
  type DailyRecord,
} from "./weekly";
import { formatMetric, metricDisplayUnits, formatMetricUnits } from "./format";

const row = (
  date: string,
  marketplaceId = "meli:a",
  revenueCents = 10000,
  pairsSold = 10,
  adsSpendCents = 1000,
): DailyRecord => ({ clientId: "a", marketplaceId, date, revenueCents, pairsSold, adsSpendCents });
describe("calendário semanal e dados diários", () => {
  it("segunda a domingo, inclusive entre anos e meses", () => {
    expect(weekStart("2027-01-03")).toBe("2026-12-28");
    expect(weekDates("2026-12-28")[6]).toBe("2027-01-03");
    expect(weekStart("2026-11-02")).toBe("2026-11-02");
    expect(shiftDay("2028-02-28", 1)).toBe("2028-02-29");
  });
  it.each(["2026-02-29", "2026-11-31", "2026-1-01", "2026-11-02T00:00:00Z", "1899-12-31", "2201-01-01", "<script>"])(
    "recusa data %s",
    date => expect(isIsoDay(date)).toBe(false),
  );
  it("valida bissexto, zero explícito, inteiros e limites", () => {
    expect(isIsoDay("2028-02-29")).toBe(true);
    expect(isDailyRecord(row("2026-11-02", "meli:a", 0, 0, 0))).toBe(true);
    for (const invalid of [
      { pairsSold: -1 },
      { pairsSold: 1.5 },
      { revenueCents: 0.5 },
      { revenueCents: "100" },
      { adsSpendCents: 100_000_000_000_000 },
    ])
      expect(isDailyRecord({ ...row("2026-11-02"), ...invalid })).toBe(false);
  });
});
describe("métricas semanais exatas", () => {
  it("soma centavos com BigInt e divide pelos dias registrados", () => {
    const summary = summarizeWeekRows([
      row("2026-11-02"),
      row("2026-11-02", "shopee:a", 20000),
      row("2026-11-04", "meli:a", 10001),
    ]);
    expect(summary).toMatchObject({ count: 3, days: 2, revenue: 40001n });
    expect(formatMetric("revenue", dailyMoney(summary, "revenue")!)).toBe("R$\u00a0200,01");
    expect(formatMetric("avgPerDay", summary.metrics!.avgPerDay)).toBe("15,0");
  });
  it("ausente é diferente de dia explicitamente zerado", () => {
    expect(summarizeWeekRows([]).metrics).toBeNull();
    const zero = summarizeWeekRows([row("2026-11-02", "meli:a", 0, 0, 0)]);
    expect(formatMetric("revenue", zero.metrics!.revenue)).toBe("R$\u00a00,00");
    expect(zero.metrics!.roas.defined).toBe(false);
    expect(zero.metrics!.adsPerPair.defined).toBe(false);
    expect(summarizeWeekRows([row("2026-11-02", "meli:a", 0, 0, 1000)]).metrics!.roas).toMatchObject({
      defined: true,
      value: { num: 0n },
    });
  });
  it("não transforma marketplace/dia ausente em queda; zero informado compara", () => {
    const compare = compareWeekRows(
      [row("2026-11-02", "meli:a", 15000), row("2026-11-03", "shopee:a", 900000)],
      [row("2026-10-26"), row("2026-10-27", "meli:a", 999999)],
    );
    expect(compare).toMatchObject({ cells: 1, days: 1 });
    expect(compare.changes.revenue).toEqual({ available: true, tenthsOfPercent: 500n });
    expect(compareWeekRows([row("2026-11-02", "meli:a", 0)], [row("2026-10-26")]).changes.revenue).toEqual({
      available: true,
      tenthsOfPercent: -1000n,
    });
  });
  it("não pula lacunas nem usa dados de outro cliente ou marketplace", () => {
    const base = {
      ...emptyWorkspace(),
      clients: [{ id: "a", name: "A" }],
      marketplaces: newMarketplaces("a"),
      dailyRecords: [row("2026-11-02"), { ...row("2026-11-02"), clientId: "b" }, row("2026-10-19")],
    };
    const summary = buildWeeklySummary(base, "a", "geral", "2026-11-02");
    expect(summary.total.revenue).toBe(10000n);
    expect(summary.comparison.cells).toBe(0);
    expect(summary.byMarket[0]!.name).toBe("Mercado Livre");
    expect(summary.daily[1]!.total.metrics).toBeNull();
    expect(base.records).toEqual([]);
  });
  it("a unidade animada termina no mesmo número exato formatado", () => {
    const metrics = summarizeWeekRows([row("2026-11-02", "meli:a", 123456789, 290, 1062500)]).metrics!;
    for (const id of ["pairs", "revenue", "ads", "roas", "avgPerDay", "adsPerPair"] as const)
      expect(formatMetricUnits(id, metricDisplayUnits(id, metrics[id])!)).toBe(formatMetric(id, metrics[id]));
  });
});
