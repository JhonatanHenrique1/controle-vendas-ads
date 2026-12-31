import { expect, it } from "vitest";
import { budgetFor, GENERAL, limitKey, type Workspace } from "./marketplace";
import { roundScaled } from "./ratio";

const period = { year: 2026, month: 11 };
const today = { ...period, day: 16 };
const client = limitKey("a", period);
const market = limitKey("a", period, "b");
const base: Workspace = {
  schemaVersion: 5,
  dailyRecords: [],
  clients: [{ id: "a", name: "Loja" }],
  marketplaces: ["a", "b"].map(id => ({ id, clientId: "a", name: id, kind: "marketplace" })),
  records: [
    {
      ...period,
      clientId: "a",
      marketplaceId: "a",
      pairsSold: 9,
      revenueCents: 12345,
      adsSpendCents: 400,
      throughDay: 10,
    },
    {
      ...period,
      clientId: "a",
      marketplaceId: "b",
      pairsSold: 3,
      revenueCents: 22222,
      adsSpendCents: 60,
      throughDay: 15,
    },
  ],
  limits: { [client]: { mode: "percent", units: 25_000 }, [market]: 100 },
};

it("calcula percentuais sobre o faturamento realizado e projeta cada canal pelo próprio corte", () => {
  const budget = budgetFor(base, "a", GENERAL, period, today);
  expect(budget).toMatchObject({
    capSoFar: 608n,
    spent: 460n,
    balanceNow: 148n,
    projectedCap: 1525n,
    remainingMonth: 1065n,
  });
  if (budget.kind !== "ready" || budget.consumption === null) throw Error("Consumo ausente");
  expect(roundScaled(budget.consumption, 3)).toBe(756n);
});

it("arredonda a soma uma vez e mantém o percentual acima de 100%", () => {
  const records = base.records.map(r => ({ ...r, revenueCents: 1, adsSpendCents: 1 }));
  const budget = budgetFor(
    { ...base, records, limits: { [client]: { mode: "percent", units: 500_000 } } },
    "a",
    GENERAL,
    period,
    today,
  );
  expect(budget).toMatchObject({ capSoFar: 1n, balanceNow: -1n, consumption: { num: 2_000_000n, den: 1_000_000n } });
});

it("teto de zero prevalece sobre o padrão e faturamento zero não causa divisão por zero", () => {
  expect(
    budgetFor(
      { ...base, limits: { ...base.limits, [market]: { mode: "percent", units: 0 } } },
      "a",
      "b",
      period,
      today,
    ),
  ).toMatchObject({ capSoFar: 0n, balanceNow: -60n, consumption: null });
  const records = base.records.map(r => ({ ...r, revenueCents: 0 }));
  expect(budgetFor({ ...base, records }, "a", "a", period, today)).toMatchObject({
    capSoFar: 0n,
    balanceNow: -400n,
    consumption: null,
  });
});
