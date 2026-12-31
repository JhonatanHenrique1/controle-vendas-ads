// @ts-expect-error -- o projeto não tem @types/node
import { readFileSync } from "node:fs";
// @ts-expect-error -- o projeto não tem @types/node
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";

const context = createContext({ localStorage: { getItem: () => null } });
for (const file of ["domain", "reverse", "kit", "worksheet-rules"])
  runInContext(readFileSync(new URL(`../../precificador/src/js/${file}.js`, import.meta.url), "utf8"), context);
const { marginGoal } = runInContext("PricingRules", context);
const calculate = runInContext("Pricing", context).calculate;
const draft = {
  channel: "Shopee",
  pairs: "1",
  cost: "27",
  price: "56,90",
  commission: "20",
  fixed: "4,50",
  tax: "10",
  ads: "0",
  shipping: "",
};

describe("margem mínima na planilha do Precificador", () => {
  it("diz o menor preço que alcança a margem, conferido pela mesma conta da planilha", () => {
    const goal = marginGoal(draft, "marketplace", 20);
    // (27,00 + 4,50) ÷ (1 − 20% − 10% − 20%) = 63,00
    expect(goal).toEqual({ below: true, price: 6300 });
    expect(calculate({ ...draft, price: "63" }, "marketplace").margin).toBeGreaterThanOrEqual(20);
    expect(calculate({ ...draft, price: "62,99" }, "marketplace").margin).toBeLessThan(20);
  });
  it("não sugere preço para quem já alcança, nem inventa um quando as taxas não deixam", () => {
    expect(marginGoal(draft, "marketplace", 10)).toEqual({ below: false, price: null });
    expect(marginGoal(draft, "marketplace", 75)).toEqual({ below: true, price: null });
  });
  it("calcula Ads percentual e não sugere para preço incompleto", () => {
    expect(marginGoal({ ...draft, adsPercent: "5" }, "marketplace", 20)).toEqual({ below: true, price: 7000 });
    const both = { ...draft, ads: "2", adsPercent: "5" };
    const goal = marginGoal(both, "marketplace", 20);
    const run = (cents: number) =>
      calculate({ ...both, price: (cents / 100).toFixed(2).replace(".", ",") }, "marketplace");
    expect(run(goal.price).margin).toBeGreaterThanOrEqual(20);
    expect(run(goal.price - 1).margin).toBeLessThan(20);
    expect(marginGoal({ ...draft, adsPercent: "55" }, "marketplace", 20).price).toBeNull();
    expect(marginGoal({ ...draft, cost: "" }, "marketplace", 20)).toBeNull();
    expect(marginGoal(draft, "marketplace", null)).toBeNull();
  });
});
