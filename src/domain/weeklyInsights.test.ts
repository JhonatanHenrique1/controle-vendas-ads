import { describe, expect, it } from "vitest";
import { emptyWorkspace, newMarketplaces } from "../storage/workspaceFormat";
import { buildWeeklySummary, type DailyRecord } from "./weekly";
import { weeklyInsights } from "./weeklyInsights";

const row = (date: string, revenueCents: number): DailyRecord => ({
  clientId: "a",
  marketplaceId: "shopee:a",
  date,
  revenueCents,
  pairsSold: 10,
  adsSpendCents: 1000,
});
const insights = (...dailyRecords: DailyRecord[]) =>
  weeklyInsights(
    buildWeeklySummary(
      { ...emptyWorkspace(), clients: [{ id: "a", name: "A" }], marketplaces: newMarketplaces("a"), dailyRecords },
      "a",
      "geral",
      "2026-11-02",
    ),
  ).join("\n");

describe("leitura da semana", () => {
  it("concorda com a quantidade de dias", () => {
    const one = insights(row("2026-10-26", 20_000), row("2026-11-02", 10_000));
    expect(one).toContain("em 1 dia registrado.");
    expect(one).toContain("-50,0% em 1 dia comparável.");
    const two = insights(
      row("2026-10-26", 20_000),
      row("2026-10-27", 20_000),
      row("2026-11-02", 10_000),
      row("2026-11-03", 10_000),
    );
    expect(two).toContain("em 2 dias registrados.");
    expect(two).toContain("-50,0% em 2 dias comparáveis.");
  });
});
