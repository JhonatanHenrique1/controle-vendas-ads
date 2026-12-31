import { describe, expect, it } from "vitest";
import { chooseMetricLayout } from "./metricLayout";

// Larguras aproximadas da Inter 700 por 1px de fonte.
const PAIRS = { valueEm: 3.2, variationWidth: 36 }; // "1.250"
const MONEY = { valueEm: 6.6, variationWidth: 40 }; // "R$ 81.250,00"
const HUGE = { valueEm: 8.2, variationWidth: 50 }; // "R$ 1.234.567,89" com "+123,4%"

const layout = (width: number, metrics = [PAIRS, MONEY, PAIRS, MONEY, PAIRS, PAIRS]) =>
  chooseMetricLayout({ width, columnGap: 16, inlineGap: 8, metrics });

describe("layout dos indicadores", () => {
  it("painel largo: três colunas, valores em 32px", () => {
    expect(layout(706)).toMatchObject({ columns: 3, fontSize: 32 });
  });

  it("variação vai para baixo em todos quando não cabe ao lado em algum", () => {
    expect(layout(706).variationInline).toBe(false);
  });

  it("variação fica ao lado quando cabe em todos", () => {
    expect(layout(1000)).toMatchObject({ columns: 3, variationInline: true });
  });

  it("valor enorme reduz a fonte no máximo até 24px antes de mudar as colunas", () => {
    const big = layout(706, [PAIRS, HUGE, PAIRS, HUGE, PAIRS, PAIRS]);
    expect(big.columns).toBe(3);
    expect(big.fontSize).toBeGreaterThanOrEqual(24);
    const narrower = layout(560, [PAIRS, HUGE, PAIRS, HUGE, PAIRS, PAIRS]);
    expect(narrower.columns).toBe(2);
    expect(narrower.fontSize).toBeGreaterThanOrEqual(24);
  });

  it("celular: uma coluna com valores legíveis", () => {
    expect(layout(308)).toMatchObject({ columns: 1, fontSize: 32 });
  });
});
