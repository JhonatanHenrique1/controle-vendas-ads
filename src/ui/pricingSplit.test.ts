// @ts-expect-error -- o projeto não tem @types/node
import { readFileSync } from "node:fs";
// @ts-expect-error -- o projeto não tem @types/node
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";

const context = createContext({ localStorage: { getItem: () => null } });
for (const file of ["domain", "kit", "worksheet-rules"])
  runInContext(readFileSync(new URL(`../../precificador/src/js/${file}.js`, import.meta.url), "utf8"), context);
const { priceSplit } = runInContext("PricingRules", context);
const calculate = runInContext("Pricing", context).calculate;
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
type Piece = { key: string; label: string; value: number; share: number };
const total = (pieces: Piece[]) => pieces.reduce((sum, piece) => sum + piece.value, 0);

describe("para onde vai o preço, no Resumo do Precificador", () => {
  it("divide o preço em custo, plataforma, imposto, afiliado e lucro, sem sobrar centavo", () => {
    const split = priceSplit(calculate(live, "live"));
    expect(split.pieces.map((piece: Piece) => [piece.key, piece.value])).toEqual([
      ["cost", 3300],
      ["platform", 1439],
      ["tax", 699],
      ["affiliate", 699],
      ["profit", 853],
    ]);
    expect(total(split.pieces)).toBe(6990);
    expect(split.loss).toBe(0);
    expect(split.pieces.find((piece: Piece) => piece.key === "platform")!.share).toBeCloseTo(1439 / 6990, 6);
  });

  it("mostra cupom pago pela loja, Ads e frete quando existem", () => {
    const split = priceSplit(calculate({ ...live, coupon: "10", ads: "2" }, "live"));
    expect(split.pieces.map((piece: Piece) => piece.key)).toEqual([
      "cost",
      "platform",
      "tax",
      "affiliate",
      "ads",
      "coupon",
      "profit",
    ]);
    expect(total(split.pieces)).toBe(6990);
  });

  it("no prejuízo, as despesas passam do preço e o lucro não vira fatia", () => {
    const split = priceSplit(calculate({ ...live, cost: "60" }, "live"));
    expect(split.pieces.some((piece: Piece) => piece.key === "profit")).toBe(false);
    expect(split.loss).toBe(6000 + 1439 + 699 + 699 - 6990);
    expect(split.pieces.reduce((sum: number, piece: Piece) => sum + piece.share, 0)).toBeCloseTo(1, 6);
  });

  it("linha incompleta não tem divisão", () => {
    expect(priceSplit(calculate({ ...live, cost: "" }, "live"))).toBeNull();
  });
});
