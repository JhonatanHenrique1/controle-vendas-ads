// @ts-expect-error -- o projeto não tem @types/node
import { readFileSync } from "node:fs";
// @ts-expect-error -- o projeto não tem @types/node
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";

/**
 * Trava as contas do Precificador. Os valores foram conferidos à mão: se um deles mudar, o preço de
 * venda sugerido mudou.
 */
type Draft = Record<string, string | boolean>;
type Result = Record<string, number | null> & { valid: boolean; errors: Record<string, string>; blankAsZero: string[] };
type Engine = {
  calculate(draft: Draft, mode: "live" | "marketplace"): Result;
  suggestPrice(
    draft: Draft,
    mode: "live" | "marketplace",
    target: number,
  ): { impossible: boolean; price?: number; result?: Result };
  parseBR(text: string): number | null;
  perPair(result: Result, draft: Draft): { pairs: number; profit: number; returnValue: number } | null;
  presets: Record<
    "live" | "marketplace",
    { id: string; commission: string; fixed: string; tax: string; affiliate: string }[]
  >;
};

const context = createContext({});
for (const file of ["domain.js", "kit.js"]) {
  runInContext(readFileSync(new URL(`../../precificador/src/js/${file}`, import.meta.url), "utf8"), context);
}
const P: Engine = runInContext("Pricing", context);

const shopee = (changes: Draft = {}): Draft => ({
  channel: "Shopee",
  cost: "27",
  price: "56,90",
  commission: "20",
  fixed: "4,50",
  tax: "10",
  ads: "2",
  shipping: "",
  ...changes,
});
const mercadoLivre = (changes: Draft = {}): Draft => ({
  channel: "Mercado Livre (Clássico)",
  cost: "32",
  price: "69,90",
  commission: "11,5",
  fixed: "8",
  tax: "10",
  ads: "2",
  shipping: "",
  ...changes,
});
const live = (changes: Draft = {}): Draft => ({
  channel: "TikTok Live",
  cost: "33,00",
  price: "52,90",
  commission: "6",
  fixed: "6,00",
  tax: "10",
  ads: "0,00",
  affiliate: "0",
  couponType: "percent",
  coupon: "20",
  couponFunded: true,
  ...changes,
});
/** Valores em centavos, como o Precificador calcula. */
function cents(result: Result) {
  const { platform, tax, affiliate, shipping, ads, returnValue, profit } = result;
  return { platform, tax, affiliate, shipping, ads, returnValue, profit };
}
const margin = (result: Result) => Number(result.margin?.toFixed(4));

describe("contas do Precificador", () => {
  it("Shopee: vale a taxa digitada na linha, em cada faixa de preço", () => {
    const low = P.calculate(shopee(), "marketplace");
    expect(cents(low)).toEqual({
      platform: 1588,
      tax: 569,
      affiliate: 0,
      shipping: 0,
      ads: 200,
      returnValue: 3533,
      profit: 633,
    });
    expect(margin(low)).toBe(11.1248);
    const middle = P.calculate(shopee({ cost: "60", price: "129,90", commission: "14", fixed: "20" }), "marketplace");
    expect(cents(middle)).toEqual({
      platform: 3819,
      tax: 1299,
      affiliate: 0,
      shipping: 0,
      ads: 200,
      returnValue: 7872,
      profit: 1672,
    });
    const high = P.calculate(shopee({ cost: "120", price: "249,90", commission: "14", fixed: "26" }), "marketplace");
    expect(cents(high)).toEqual({
      platform: 6099,
      tax: 2499,
      affiliate: 0,
      shipping: 0,
      ads: 200,
      returnValue: 16392,
      profit: 4192,
    });
  });

  it("Mercado Livre: comissão com vírgula, frete descontado do retorno e afiliado ignorado", () => {
    expect(cents(P.calculate(mercadoLivre(), "marketplace"))).toEqual({
      platform: 1604,
      tax: 699,
      affiliate: 0,
      shipping: 0,
      ads: 200,
      returnValue: 4687,
      profit: 1287,
    });
    const premium = P.calculate(
      mercadoLivre({
        channel: "Mercado Livre (Premium)",
        cost: "74",
        price: "144,90",
        commission: "19",
        fixed: "14",
        shipping: "21,45",
        affiliate: "10",
      }),
      "marketplace",
    );
    expect(cents(premium)).toEqual({
      platform: 4153,
      tax: 1449,
      affiliate: 0,
      shipping: 2145,
      ads: 200,
      returnValue: 6743,
      profit: -857,
    });
    expect(margin(premium)).toBe(-5.9144);
  });

  it("TikTok Shop: afiliado entra na conta", () => {
    const result = P.calculate(
      {
        channel: "TikTok Shop",
        cost: "27",
        price: "57,90",
        commission: "12",
        fixed: "6",
        tax: "10",
        affiliate: "10",
        ads: "0",
        shipping: "",
      },
      "marketplace",
    );
    expect(cents(result)).toEqual({
      platform: 1295,
      tax: 579,
      affiliate: 579,
      shipping: 0,
      ads: 0,
      returnValue: 3337,
      profit: 637,
    });
  });

  it("Live: cupom da plataforma não reduz a base; cupom da loja reduz", () => {
    expect(cents(P.calculate(live(), "live"))).toEqual({
      platform: 917,
      tax: 529,
      affiliate: 0,
      shipping: 0,
      ads: 0,
      returnValue: 3844,
      profit: 544,
    });
    expect(cents(P.calculate(live({ couponFunded: false }), "live"))).toEqual({
      platform: 854,
      tax: 423,
      affiliate: 0,
      shipping: 0,
      ads: 0,
      returnValue: 2955,
      profit: -345,
    });
    expect(
      cents(P.calculate(live({ couponType: "fixed", coupon: "5", couponFunded: false, affiliate: "10" }), "live")),
    ).toEqual({ platform: 887, tax: 479, affiliate: 479, shipping: 0, ads: 0, returnValue: 2945, profit: -355 });
  });

  it("campo de taxa vazio conta como zero e é informado em blankAsZero", () => {
    const result = P.calculate(
      { channel: "Shopee", cost: "50", price: "100", commission: "", fixed: "", tax: "", ads: "", shipping: "" },
      "marketplace",
    );
    expect(cents(result)).toEqual({
      platform: 0,
      tax: 0,
      affiliate: 0,
      shipping: 0,
      ads: 0,
      returnValue: 10000,
      profit: 5000,
    });
    expect([...result.blankAsZero]).toEqual(["commission", "fixed", "tax", "shipping", "ads"]);
  });

  it("Ads em porcentagem soma ao Ads em reais", () => {
    const result = P.calculate(
      shopee({ cost: "50", price: "100", commission: "10", fixed: "", adsPercent: "5" }),
      "marketplace",
    );
    expect(cents(result)).toEqual({
      platform: 1000,
      tax: 1000,
      affiliate: 0,
      shipping: 0,
      ads: 700,
      returnValue: 8000,
      profit: 2300,
    });
  });

  it("recusa custo vazio, preço zero e percentual acima de 100", () => {
    expect(Object.keys(P.calculate(shopee({ cost: "" }), "marketplace").errors)).toEqual(["cost"]);
    expect(Object.keys(P.calculate(shopee({ price: "0" }), "marketplace").errors)).toEqual(["price"]);
    expect(Object.keys(P.calculate(shopee({ commission: "101" }), "marketplace").errors)).toEqual(["commission"]);
  });

  it("meio centavo arredonda para cima", () => {
    expect(
      P.calculate(
        {
          channel: "Shopee",
          cost: "1",
          price: "10,05",
          commission: "10",
          fixed: "0",
          tax: "0",
          ads: "0",
          shipping: "0",
        },
        "marketplace",
      ).commission,
    ).toBe(101);
  });

  it("kit: lucro por par é o lucro da venda dividido pelos pares", () => {
    const kit = shopee({ cost: "54", price: "109,90", pairs: "2" });
    expect(P.perPair(P.calculate(kit, "marketplace"), kit)).toEqual({ pairs: 2, profit: 822, returnValue: 3622 });
  });

  it("preço a partir da margem: o menor preço que alcança a meta", () => {
    expect(P.suggestPrice(shopee(), "marketplace", 0).price).toBe(4786);
    expect(P.suggestPrice(shopee(), "marketplace", 20).price).toBe(6700);
    expect(P.suggestPrice(mercadoLivre(), "marketplace", 15).price).toBe(6616);
    expect(P.suggestPrice(live({ couponFunded: false }), "live", 20).price).toBe(7617);
    expect(P.suggestPrice(shopee({ commission: "60", tax: "30" }), "marketplace", 20).impossible).toBe(true);
  });

  it("lê números digitados com vírgula, ponto de milhar e R$", () => {
    expect(["1.234,56", "1.234", "12.5", "50,9", "R$ 10,00", "abc", "1,2,3", ""].map(text => P.parseBR(text))).toEqual([
      1234.56,
      1234,
      12.5,
      50.9,
      10,
      null,
      null,
      null,
    ]);
  });

  it("taxas de exemplo do sistema continuam as mesmas", () => {
    const rates = (mode: "live" | "marketplace") =>
      Object.fromEntries(
        P.presets[mode].map(preset => [
          preset.id,
          [preset.commission, preset.fixed, preset.tax, preset.affiliate].join(" "),
        ]),
      );
    expect(rates("marketplace")).toEqual({
      "mercado-livre": "16,00 6,00 6,00 0,00",
      "mercado-livre-classico": "12,00 6,00 6,00 0,00",
      shopee: "14,00 4,00 6,00 0,00",
      shein: "12,00 0,00 6,00 0,00",
      "tiktok-shop": "6,00 4,00 6,00 0,00",
      "marketplace-custom": "0,00 0,00 0,00 0,00",
    });
    expect(rates("live")).toEqual({
      "tiktok-live": "6,00 4,00 8,00 6,00",
      "shopee-live": "14,00 4,00 6,00 5,00",
      "mercado-livre-live": "16,00 6,00 6,00 5,00",
      "shein-live": "12,00 0,00 6,00 5,00",
      "live-custom": "0,00 0,00 0,00 0,00",
    });
  });
});
