import { describe, expect, it } from "vitest";
import { comparableStoreWindows, compareStoreTotals, storeRange } from "./consolidated";
import type { MarketRecord, Workspace } from "./marketplace";
import type { CalendarDay, Period } from "./period";

const today: CalendarDay = { year: 2026, month: 12, day: 3 };
const nov: Period = { year: 2026, month: 11 };
const oct: Period = { year: 2026, month: 10 };
const rec = (
  period: Period,
  marketplaceId: string,
  pairsSold: number,
  revenueCents: number,
  adsSpendCents: number,
): MarketRecord => ({ ...period, clientId: "a", marketplaceId, pairsSold, revenueCents, adsSpendCents });
const workspace = (records: MarketRecord[]): Workspace => ({
  schemaVersion: 4,
  limits: {},
  dailyRecords: [],
  clients: [{ id: "a", name: "Loja A" }],
  marketplaces: [
    { id: "shopee", clientId: "a", name: "Shopee", kind: "marketplace" },
    { id: "ml", clientId: "a", name: "Mercado Livre", kind: "marketplace" },
    { id: "tiktok", clientId: "a", name: "TikTok Shop", kind: "marketplace" },
  ],
  records,
});
const all = new Set(["shopee", "ml", "tiktok"]);
const month = storeRange("month", nov, today);
const changesOf = (result: ReturnType<typeof comparableStoreWindows>) =>
  compareStoreTotals(result.current.combined, result.previous.combined)?.changes;

describe("consolidado de lojas: a variação compara só lojas lançadas nos dois períodos", () => {
  it("caso da auditoria: novembro com 3 lojas e outubro só com a Shopee dá 0% e lista as lojas fora", () => {
    const result = comparableStoreWindows(
      workspace([
        rec(nov, "shopee", 20, 100_000, 10_000),
        rec(nov, "ml", 200, 2_000_000, 50_000),
        rec(nov, "tiktok", 0, 0, 0),
        rec(oct, "shopee", 20, 100_000, 10_000),
      ]),
      all,
      month,
      today,
    );
    expect([...result.common]).toEqual(["shopee"]);
    expect(result.onlyCurrent).toEqual(["ml", "tiktok"]);
    expect(result.onlyPrevious).toEqual([]);
    expect(changesOf(result)?.pairs).toEqual({ available: true, tenthsOfPercent: 0n });
    expect(changesOf(result)?.ads).toEqual({ available: true, tenthsOfPercent: 0n });
  });

  it("loja lançada só no mês anterior também fica fora", () => {
    const result = comparableStoreWindows(
      workspace([
        rec(nov, "shopee", 30, 150_000, 10_000),
        rec(oct, "shopee", 20, 100_000, 10_000),
        rec(oct, "ml", 100, 1_000_000, 20_000),
      ]),
      all,
      month,
      today,
    );
    expect(result.onlyPrevious).toEqual(["ml"]);
    expect(changesOf(result)?.pairs).toEqual({ available: true, tenthsOfPercent: 500n });
  });

  it("com as mesmas lojas nos dois meses nada fica fora e a soma é a de todas", () => {
    const result = comparableStoreWindows(
      workspace([
        rec(nov, "shopee", 30, 150_000, 10_000),
        rec(nov, "ml", 30, 300_000, 10_000),
        rec(oct, "shopee", 20, 100_000, 10_000),
        rec(oct, "ml", 20, 200_000, 10_000),
      ]),
      all,
      month,
      today,
    );
    expect([...result.common]).toEqual(["shopee", "ml"]);
    expect(result.onlyCurrent).toEqual([]);
    expect(changesOf(result)?.revenue).toEqual({ available: true, tenthsOfPercent: 500n });
  });

  it("sem nenhuma loja em comum não existe variação", () => {
    const result = comparableStoreWindows(
      workspace([rec(nov, "ml", 200, 2_000_000, 50_000), rec(oct, "shopee", 20, 100_000, 10_000)]),
      all,
      month,
      today,
    );
    expect(result.common.size).toBe(0);
    expect(changesOf(result)).toBeUndefined();
  });
});
