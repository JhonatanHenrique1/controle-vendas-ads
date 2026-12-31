// @ts-expect-error -- o projeto não tem @types/node
import { readFileSync } from "node:fs";
// @ts-expect-error -- o projeto não tem @types/node
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { readSamples } from "./pricingSamples";

const context = createContext({});
runInContext(readFileSync(new URL("../../precificador/src/js/domain.js", import.meta.url), "utf8"), context);
const engine = runInContext("Pricing", context);
const draft = {
  channel: "Shopee",
  cost: "27",
  price: "56,90",
  commission: "20",
  fixed: "4,50",
  tax: "10",
  ads: "2",
  shipping: "",
};

describe("preços do Precificador na estimativa de lucro", () => {
  it("usa a conta do Precificador, sem os anúncios, e pula o preço incompleto", () => {
    const raw = JSON.stringify({
      clients: [{ id: 1, name: "Loja", live: [], marketplace: [{ draft }, { draft: { ...draft, cost: "" } }, {}] }],
    });
    // 56,90 - 11,38 - 4,50 - 5,69 - 27,00 = 8,33; os R$ 2,00 de anúncio não entram.
    expect(readSamples(raw, engine)).toEqual([
      { id: "1", name: "Loja", samples: [{ channel: "Shopee", profitCents: 833, baseCents: 5690 }] },
    ]);
  });
  it("sem dados ou com dados ilegíveis não há preços", () => {
    expect([readSamples(null, engine), readSamples("{", engine), readSamples("[]", engine)]).toEqual([[], [], []]);
  });
});

it.each([
  ["", ""],
  ["5", ""],
  ["", "5"],
  ["3", "2"],
])("remove Ads fixo %s e percentual %s sem alterar o produto", (ads, adsPercent) => {
  const row = { ...draft, price: "100", cost: "60", commission: "10", fixed: "0", ads, adsPercent };
  const raw = JSON.stringify({ clients: [{ id: "a", name: "Teste", marketplace: [{ draft: row }] }] });
  const original = engine.calculate(row, "marketplace");
  expect(original.profit).toBe(ads || adsPercent ? 1500 : 2000);
  expect(readSamples(raw, engine)[0]!.samples[0]).toEqual({ channel: "Shopee", profitCents: 2000, baseCents: 10000 });
  expect(engine.calculate(row, "marketplace")).toEqual(original);
});

it("mantém a base líquida do cupom da loja e a integral do cupom da plataforma na Live", () => {
  const live = [false, true].map(couponFunded => ({
    draft: {
      ...engine.createDraft("live"),
      price: "100",
      cost: "40",
      couponType: "percent",
      coupon: "10",
      couponFunded,
      ads: "5",
    },
  }));
  const raw = JSON.stringify({ clients: [{ id: "a", name: "Teste", live }] });
  expect(readSamples(raw, engine)[0]!.samples.map(s => s.baseCents)).toEqual([9000, 10000]);
});
