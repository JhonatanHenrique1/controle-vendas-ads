import { describe, expect, it } from "vitest";
import {
  formatAverage,
  formatMetric,
  formatMoney,
  formatMoneyInput,
  formatPairs,
  formatVariation,
  scaledToDecimal,
  formatMetricWithShare,
} from "./format";
import { ratio } from "./ratio";

const plain = (text: string) => text.replace(/ /g, " ");

describe("formatação pt-BR", () => {
  it("converte inteiros escalados em decimais exatos", () => {
    expect(scaledToDecimal(403n, 1)).toBe("40.3");
    expect(scaledToDecimal(5n, 2)).toBe("0.05");
    expect(scaledToDecimal(-59n, 1)).toBe("-5.9");
    expect(scaledToDecimal(0n, 1)).toBe("0.0");
  });

  it("pares, dinheiro e campos", () => {
    expect(formatPairs(1250)).toBe("1.250");
    expect(plain(formatMoney(8_125_000))).toBe("R$ 81.250,00");
    expect(plain(formatMoney(0))).toBe("R$ 0,00");
    expect(plain(formatMoney(123_456_789))).toBe("R$ 1.234.567,89");
    expect(formatMoneyInput(8_125_000)).toBe("81.250,00");
  });

  it("média com uma casa e ROAS com duas casas e sufixo", () => {
    expect(formatAverage(ratio(1250, 31))).toBe("40,3");
    expect(formatAverage(ratio(1, 20))).toBe("0,1");
    expect(formatMetric("roas", { defined: true, value: ratio(8_125_000, 1_062_500) })).toBe("7,65x");
    expect(formatMetric("roas", { defined: true, value: ratio(0, 5) })).toBe("0,00x");
    // Retorno e peso do Ads lado a lado: 25,64x é o mesmo que Ads em 3,9% do faturamento.
    expect(formatMetricWithShare("roas", { defined: true, value: ratio(2_564_000, 100_000) })).toBe("25,64x (3,9%)");
    expect(formatMetricWithShare("roas", { defined: true, value: ratio(0, 5) })).toBe("0,00x");
    expect(formatMetricWithShare("roas", { defined: false, reason: "noAds" } as never)).toBe("—");
    expect(formatMetricWithShare("pairs", { defined: true, value: ratio(12) })).toBe("12");
  });

  it("variação com sinal e uma casa", () => {
    expect(formatVariation(84n)).toBe("+8,4%");
    expect(formatVariation(-31n)).toBe("-3,1%");
    expect(formatVariation(0n)).toBe("0,0%");
    expect(formatVariation(1234n)).toBe("+123,4%");
  });
});
