import { describe, expect, it } from "vitest";
import { consolidateRange, storeGroups } from "./consolidated";
import type { Workspace } from "./marketplace";
import type { CalendarDay, Period } from "./period";
import { ratio } from "./ratio";

const consolidateStores = (base: Workspace, stores: ReadonlySet<string>, month: Period, now: CalendarDay) =>
  consolidateRange(base, stores, { kind: "months", months: [month] }, now);

const period = { year: 2026, month: 10 };
const today = { year: 2026, month: 11, day: 6 };
const base: Workspace = {
  schemaVersion: 4,
  limits: {},
  dailyRecords: [],
  clients: [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ],
  marketplaces: [
    { id: "a-shop", clientId: "a", name: "Loja", kind: "marketplace" },
    { id: "b-shop", clientId: "b", name: "Loja", kind: "marketplace" },
    { id: "empty", clientId: "a", name: "Sem dados", kind: "marketplace" },
    { id: "old", clientId: "b", name: "Não separado", kind: "legacy" },
  ],
  records: [
    { ...period, clientId: "a", marketplaceId: "a-shop", pairsSold: 310, revenueCents: 310_000, adsSpendCents: 31_000 },
    { ...period, clientId: "b", marketplaceId: "b-shop", pairsSold: 31, revenueCents: 62_000, adsSpendCents: 31_000 },
    { ...period, month: 9, clientId: "b", marketplaceId: "old", pairsSold: 10, revenueCents: 1_000, adsSpendCents: 0 },
  ],
};
const stores = new Set(["a-shop", "b-shop", "empty", "old"]);
const value = (num: bigint, den = 1n) => ({ defined: true, value: ratio(num, den) });

describe("consolidado de lojas", () => {
  it("soma registros de clientes diferentes pelo ID e divide pelos dias em comum uma vez", () => {
    const summary = consolidateStores(base, stores, period, today);
    expect(summary.rows.size).toBe(2);
    expect(summary.commonDays).toBe(31);
    expect(summary.totals).toMatchObject({
      pairs: value(341n),
      revenue: value(372_000n),
      ads: value(62_000n),
      roas: value(372_000n, 62_000n),
      adsPerPair: value(62_000n, 341n),
      avgPerDay: value(341n, 31n),
      revenuePerDay: value(372_000n, 31n),
      adsPerDay: value(62_000n, 31n),
    });
    expect(summary.averages?.pairs).toEqual(value(341n, 2n));
    expect(summary.averages?.adsPerPair).toEqual(value(341_000n, 620n));
  });

  it("soma os ritmos individuais quando as datas de corte são diferentes", () => {
    const changed = {
      ...base,
      records: base.records.map(row => (row.marketplaceId === "b-shop" ? { ...row, throughDay: 10 } : row)),
    };
    const summary = consolidateStores(changed, stores, period, today);
    expect(summary.commonDays).toBeNull();
    expect(summary.totals?.pairs).toEqual(value(341n));
    expect(summary.totals?.avgPerDay).toEqual(value(4061n, 310n));
    expect(summary.totals?.revenuePerDay).toEqual(value(5_022_000n, 310n));
    expect(summary.totals?.adsPerDay).toEqual(value(1_271_000n, 310n));
    expect(summary.dailyBasis).toBe("perStore");
    expect(summary.dailyStoreCount).toBe(2);
    expect(summary.rows.get("b-shop")?.metrics.revenuePerDay).toEqual(value(62_000n, 10n));
  });

  it("mantém lançamentos anteriores e distingue ausência de gasto de ausência de registros", () => {
    expect(storeGroups(base)[1]?.stores[1]?.name).toBe("Lançamentos anteriores");
    const september = { ...period, month: 9 };
    const history = consolidateStores(base, stores, september, today);
    expect(history.totals?.ads).toEqual(value(0n));
    expect(history.averages?.roas).toBeNull();
    expect(consolidateStores(base, new Set(), period, today).totals).toBeNull();
  });
});
