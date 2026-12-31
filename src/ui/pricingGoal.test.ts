// @ts-expect-error -- o projeto não tem @types/node
import { readFileSync } from "node:fs";
// @ts-expect-error -- o projeto não tem @types/node
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";

const context = createContext({ localStorage: { getItem: () => null } });
for (const file of ["domain", "kit", "worksheet-rules"])
  runInContext(readFileSync(new URL(`../../precificador/src/js/${file}.js`, import.meta.url), "utf8"), context);
const { priceForGoal, readGoal } = runInContext("PricingRules", context);
const P = runInContext("Pricing", context);
type Draft = Record<string, unknown>;
const at = (draft: Draft, mode: string, cents: number) =>
  P.calculate({ ...draft, price: P.formatBR(cents / 100) }, mode);
const live = {
  channel: "TikTok Live",
  pairs: "1",
  cost: "33",
  price: "69,90",
  commission: "12",
  fixed: "6",
  tax: "10",
  ads: "0",
  shipping: "0",
  affiliate: "10",
  coupon: "",
  couponType: "percent",
  couponFunded: false,
};
const shopee = {
  channel: "Shopee",
  pairs: "2",
  cost: "60",
  price: "129,90",
  commission: "20",
  fixed: "4",
  tax: "10",
  ads: "0",
  adsPercent: "5",
  shipping: "5",
  affiliate: "",
};

describe("preço a partir do lucro ou da margem desejada", () => {
  it("acha o menor preço que dá o lucro pedido, pela mesma conta da planilha", () => {
    const found = priceForGoal(live, "live", { kind: "profit", cents: 1000 });
    expect(found.impossible).toBe(false);
    expect(found.result.profit).toBeGreaterThanOrEqual(1000);
    expect(at(live, "live", found.price - 1).profit).toBeLessThan(1000);
    expect(found.price).toBeGreaterThan(6990);
  });

  it("baixa o preço quando o lucro pedido é menor que o atual", () => {
    const found = priceForGoal(live, "live", { kind: "profit", cents: 500 });
    expect(found.price).toBeLessThan(6990);
    expect(at(live, "live", found.price - 1).profit).toBeLessThan(500);
  });

  it("acha a margem pedida com Ads em porcentagem e com cupom da loja", () => {
    const found = priceForGoal(shopee, "marketplace", { kind: "margin", value: 15 });
    expect(found.result.margin).toBeGreaterThanOrEqual(15);
    expect(at(shopee, "marketplace", found.price - 1).margin).toBeLessThan(15);
    const coupon = { ...live, coupon: "10" };
    const withCoupon = priceForGoal(coupon, "live", { kind: "profit", cents: 1000 });
    expect(withCoupon.result.profit).toBeGreaterThanOrEqual(1000);
    expect(at(coupon, "live", withCoupon.price - 1).profit).toBeLessThan(1000);
  });

  it("avisa quando as taxas não deixam chegar na margem, e não calcula linha incompleta", () => {
    expect(priceForGoal(live, "live", { kind: "margin", value: 70 })).toEqual({ impossible: true });
    expect(priceForGoal({ ...live, cost: "" }, "live", { kind: "profit", cents: 1000 })).toBeNull();
  });

  it("entende o que foi digitado em reais ou em porcentagem", () => {
    expect(readGoal("10", "profit")).toEqual({ kind: "profit", cents: 1000 });
    expect(readGoal("R$ 12,50", "profit")).toEqual({ kind: "profit", cents: 1250 });
    expect(readGoal("15%", "margin")).toEqual({ kind: "margin", value: 15 });
    expect(readGoal("-3", "profit")).toBeNull();
    expect(readGoal("100", "margin")).toBeNull();
    expect(readGoal("abc", "profit")).toBeNull();
  });
});
