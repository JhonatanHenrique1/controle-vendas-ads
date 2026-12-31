import { expect, it } from "vitest";
import { comparableYear } from "./consolidatedYear";
import { storeRange } from "./consolidated";
import type { Workspace } from "./marketplace";
const today = { year: 2026, month: 11, day: 10 };
const row = (year: number, month: number, revenueCents: number, throughDay?: number) => ({
  clientId: "c",
  marketplaceId: "m",
  year,
  month,
  pairsSold: 100,
  revenueCents,
  adsSpendCents: 10,
  ...(throughDay ? { throughDay } : {}),
});
const base = (records: Workspace["records"]): Workspace => ({
  schemaVersion: 4,
  clients: [],
  marketplaces: [],
  records,
  dailyRecords: [],
  limits: {},
});
it("todo período inclui lacunas entre primeiro e último mês", () => {
  const result = storeRange("all", today, today, [
    { year: 2025, month: 12 },
    { year: 2026, month: 2 },
  ]);
  expect(result).toEqual({
    kind: "months",
    months: [
      { year: 2025, month: 12 },
      { year: 2026, month: 1 },
      { year: 2026, month: 2 },
    ],
  });
});
it("ano compara meses comuns e ajusta novembro sem arredondar centavos", () => {
  const result = comparableYear(
    base([row(2026, 10, 200), row(2025, 10, 100), row(2026, 11, 90, 9), row(2025, 11, 101), row(2025, 12, 9999)]),
    new Set(["m"]),
    2026,
    today,
  );
  const current = result.current.totals!.revenue,
    prior = result.previous.totals!.revenue;
  expect(current.defined && current.value.num === 290n * current.value.den).toBe(true);
  expect(prior.defined && prior.value.num * 10n === 1303n * prior.value.den).toBe(true);
  expect(result.estimated).toBe(true);
});
it("sem ano anterior não inventa comparação", () => {
  const result = comparableYear(base([row(2026, 10, 200)]), new Set(["m"]), 2026, today);
  expect(result.current.totals).toBeNull();
  expect(result.previous.totals).toBeNull();
});
