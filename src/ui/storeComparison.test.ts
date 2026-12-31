import { describe, expect, it } from "vitest";
import { comparableStoreWindows, storeRange, type RangeMode } from "../domain/consolidated";
import type { MarketRecord, Workspace } from "../domain/marketplace";
import { previousPeriod, type Period } from "../domain/period";
import { ratio } from "../domain/ratio";
import { compareIndicators, windowBasis } from "./storeComparison";

const today = { year: 2026, month: 12, day: 30 };
const november = { year: 2026, month: 11 };

/** `launched[0]` é novembro/2026, `launched[1]` é outubro, e assim por diante; `null` é mês sem lançamento. */
function windows(mode: RangeMode, launched: readonly (number | null)[], extra: Partial<MarketRecord> = {}) {
  const records: MarketRecord[] = [];
  let at: Period = november;
  for (const revenue of launched) {
    if (revenue !== null)
      records.push({
        ...at,
        clientId: "a",
        marketplaceId: "s",
        pairsSold: 100,
        revenueCents: revenue,
        adsSpendCents: 10_000,
        ...(records.length ? {} : extra),
      });
    at = previousPeriod(at);
  }
  const base: Workspace = {
    schemaVersion: 4,
    limits: {},
    dailyRecords: [],
    records,
    clients: [{ id: "a", name: "A" }],
    marketplaces: [{ id: "s", clientId: "a", name: "Loja", kind: "marketplace" }],
  };
  const range = storeRange(mode, november, today, [], true);
  if (range.kind !== "months") throw Error("intervalo incorreto");
  return { size: range.months.length, windows: comparableStoreWindows(base, new Set(["s"]), range, today) };
}
const months = (count: number, value: number | null) => Array.from({ length: count }, () => value);
const revenueOf = (mode: RangeMode, launched: readonly (number | null)[], extra?: Partial<MarketRecord>) => {
  const data = windows(mode, launched, extra);
  return {
    basis: windowBasis(data.windows, data.size),
    item: compareIndicators(data.windows, null, data.size).items.find(entry => entry.id === "revenue")!,
  };
};

describe("período anterior com meses faltando", () => {
  it("com os mesmos meses nos dois lados, compara os totais", () => {
    const { basis, item } = revenueOf("three", months(6, 1_000));
    expect(basis).toEqual({ kind: "same" });
    expect(item).toMatchObject({ estimate: false, trend: { available: true, tenthsOfPercent: 0n } });
  });

  it("11 de 12 meses lançados: compara a média por mês lançado, marcada como estimativa", () => {
    // 12 × R$ 200 contra 11 × R$ 100: por mês, +100%; pelos totais seria +118,2%.
    const { basis, item } = revenueOf("twelve", [...months(12, 20_000), ...months(11, 10_000)]);
    expect(basis).toEqual({ kind: "perMonth", current: 12, previous: 11, size: 12 });
    expect(item).toMatchObject({ estimate: true, trend: { available: true, tenthsOfPercent: 1000n } });
    expect(item.priorValue).toEqual({ defined: true, value: ratio(110_000, 11) });
  });

  it.each([
    ["three", 3, 2],
    ["six", 6, 3],
    ["twelve", 12, 6],
  ] as const)("%s: o mínimo é metade dos meses, arredondada para cima", (mode, size, minimum) => {
    expect(revenueOf(mode, [...months(size, 20_000), ...months(minimum, 10_000)]).basis.kind).toBe("perMonth");
    const below = revenueOf(mode, [...months(size, 20_000), ...months(minimum - 1, 10_000)]);
    expect(below.basis.kind).toBe("none");
    expect(below.item.trend ?? null).toBeNull();
    expect(below.item.priorValue).toBeNull();
  });

  it("a trava vale também quando faltam meses no período escolhido", () => {
    expect(revenueOf("six", [20_000, 20_000, null, null, null, null, ...months(6, 10_000)]).basis.kind).toBe("none");
    expect(revenueOf("six", [20_000, 20_000, 20_000, null, null, null, ...months(6, 10_000)]).basis).toMatchObject({
      kind: "perMonth",
      current: 3,
      previous: 6,
    });
  });

  it("com um mês lançado só em parte, usa o ritmo diário em vez da média por mês", () => {
    const { basis, item } = revenueOf("three", [...months(3, 31_000), ...months(2, 31_000)], { throughDay: 10 });
    expect(basis.kind).toBe("perDay");
    expect(item.estimate).toBe(true);
  });
});
