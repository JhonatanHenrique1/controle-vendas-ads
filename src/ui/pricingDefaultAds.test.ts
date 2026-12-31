// @ts-expect-error -- o projeto não tem @types/node
import { readFileSync } from "node:fs";
// @ts-expect-error -- o projeto não tem @types/node
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";

const context = createContext({
  localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
});
for (const file of ["domain", "kit", "worksheet-rules", "storage"])
  runInContext(readFileSync(new URL(`../../precificador/src/js/${file}.js`, import.meta.url), "utf8"), context);
const { adsDefault, ownRates, rateNotice } = runInContext("PricingRules", context);
const { checkClientRates } = runInContext("PricingStorage", context);
const P = runInContext("Pricing", context);
const at = "2026-12-18T12:00:00.000Z";

describe("Ads nos Padrões do Precificador", () => {
  it("guarda Ads em reais ou em porcentagem nas taxas do cliente", () => {
    const rates = {
      "mercado-livre-classico": { commission: "14", adsPercent: "6", revisadoEm: at },
      "tiktok-live": { tax: "9,5", ads: "2,00", revisadoEm: at },
    };
    const { clean, problems } = checkClientRates(rates);
    expect(problems).toEqual([]);
    expect(clean["mercado-livre-classico"].adsPercent).toBe("6");
    expect(clean["tiktok-live"].ads).toBe("2,00");
  });

  it("recusa Ads em porcentagem na live e porcentagem acima de 100", () => {
    expect(checkClientRates({ "tiktok-live": { adsPercent: "6", revisadoEm: at } }).problems.length).toBe(1);
    expect(checkClientRates({ shopee: { adsPercent: "150", revisadoEm: at } }).problems.length).toBe(1);
  });

  it("uma linha nova recebe só a forma escolhida, e a outra fica zerada", () => {
    expect(adsDefault({ adsPercent: "6" }, "marketplace")).toEqual({ ads: "0", adsPercent: "6" });
    expect(adsDefault({ ads: "2,00" }, "marketplace")).toEqual({ ads: "2,00", adsPercent: "" });
    expect(adsDefault({ ads: "2,00" }, "live")).toEqual({ ads: "2,00" });
    expect(adsDefault({}, "marketplace")).toBeNull();
  });

  it("a conta usa o Ads em porcentagem do padrão sobre o preço", () => {
    const draft = {
      channel: "Mercado Livre (Clássico)",
      pairs: "1",
      cost: "33",
      price: "100",
      commission: "14",
      fixed: "0",
      tax: "0",
      shipping: "0",
      ...adsDefault({ adsPercent: "6" }, "marketplace"),
    };
    expect(P.calculate(draft, "marketplace").ads).toBe(600);
  });

  it("marca como taxa própria o Ads diferente do padrão, quando o padrão tem Ads", () => {
    const preset = { commission: "14", fixed: "0", tax: "0", adsPercent: "6" };
    expect(
      ownRates({ commission: "14", fixed: "0", tax: "0", ads: "0", adsPercent: "6" }, preset, "marketplace"),
    ).toEqual([]);
    expect(
      ownRates({ commission: "14", fixed: "0", tax: "0", ads: "0", adsPercent: "8" }, preset, "marketplace").map(
        (item: { field: string }) => item.field,
      ),
    ).toEqual(["adsPercent"]);
    expect(
      ownRates(
        { commission: "14", fixed: "0", tax: "0", ads: "3" },
        { commission: "14", fixed: "0", tax: "0" },
        "marketplace",
      ),
    ).toMatchObject([{ field: "ads", standard: null }]);
  });
  it("distingue Ads sem padrão de zero configurado e agrupa divergências", () => {
    expect(ownRates({ ads: "0" }, {}, "marketplace")).toEqual([]);
    expect(rateNotice(ownRates({ adsPercent: "3" }, {}, "marketplace")).summary).toContain("sem padrão");
    expect(rateNotice(ownRates({ adsPercent: "3" }, { adsPercent: "0" }, "marketplace")).summary).toContain(
      "≠ padrão 0%",
    );
    const notice = rateNotice(ownRates({ tax: "9,5", commission: "7" }, { tax: "10", commission: "8" }, "marketplace"));
    expect(notice.details).toContain("Imposto 9,5% ≠ padrão 10%");
    expect(notice.summary).toBe("2 taxas para conferir");
    expect(ownRates({ adsPercent: "5" }, {}, "live")).toEqual([]);
  });
});
