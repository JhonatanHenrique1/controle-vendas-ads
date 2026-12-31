import { describe, expect, it } from "vitest";
import { averageSide, decompose, monthSide } from "./decomposition";
import type { MonthlyRecord } from "./record";

const TODAY = { year: 2026, month: 12, day: 14 };
const row = (
  year: number,
  month: number,
  pairsSold: number,
  revenueCents: number,
  adsSpendCents: number,
  throughDay?: number,
): MonthlyRecord => ({ year, month, pairsSold, revenueCents, adsSpendCents, ...(throughDay ? { throughDay } : {}) });
const records = [
  row(2026, 12, 100, 1_000_000, 60_000, 10),
  row(2026, 11, 788, 7_605_000, 394_000),
  row(2026, 10, 1000, 9_680_000, 438_000),
  row(2026, 9, 900, 9_000_000, 450_000),
  row(2026, 8, 800, 8_000_000, 400_000),
];
const side = (month: number) => monthSide(records, { year: 2026, month }, TODAY)!;

describe("decomposição mês x mês", () => {
  it("separa a variação do faturamento em efeito volume e efeito ticket, que somam o total", () => {
    const result = decompose(side(11), side(10))!;
    // 7.605.000 ÷ 9.680.000 = -21,4%; pares 788 ÷ 1000 = -21,2%.
    expect(result.estimate).toBe(false);
    expect(result.revenue).toBe(-214n);
    expect(result.pairs).toBe(-212n);
    // Ticket: 9.680,00 → 9.651,02 por 100 pares = -0,3%.
    expect(result.ticket).toBe(-3n);
    // Volume: (788 − 1000) × 96,80 ÷ 96.800 = -21,2 pontos; ticket: o resto.
    expect(result.volumeEffect).toBe(-212n);
    expect(result.ticketEffect).toBe(-2n);
    // Ads por par: 500,00 contra 438,00 centavos = +14,2%.
    expect(result.adsPerPair).toBe(142n);
    expect(result.current.ticket).toEqual({ num: 7_605_000n, den: 788n });
  });

  it("mês em andamento compara pelo ritmo diário e avisa", () => {
    // Dezembro: R$ 1.000 por dia em 10 dias. Novembro: 7.605.000 ÷ 30 = R$ 2.535 por dia.
    const result = decompose(side(12), side(11))!;
    expect(result.estimate).toBe(true);
    expect(result.revenue).toBe(-606n);
  });

  it("compara com a média dos três meses anteriores", () => {
    const average = averageSide(records, { year: 2026, month: 11 }, TODAY, 3)!;
    expect(average.months).toBe(3);
    // Média de faturamento: (9.680.000 + 9.000.000 + 8.000.000) ÷ 3 = 8.893.333,33.
    const result = decompose(side(11), average)!;
    expect(result.revenue).toBe(-145n);
    expect(result.estimate).toBe(false);
  });

  it("sem lançamento, sem pares ou sem faturamento de base não há decomposição", () => {
    expect(monthSide(records, { year: 2026, month: 7 }, TODAY)).toBeNull();
    expect(averageSide(records, { year: 2026, month: 8 }, TODAY, 3)).toBeNull();
    expect(decompose(side(11), monthSide([row(2026, 10, 0, 0, 0)], { year: 2026, month: 10 }, TODAY)!)).toBeNull();
  });

  it("mês zerado contra um mês com venda: queda de 100% toda por volume", () => {
    const zero = monthSide([row(2026, 11, 0, 0, 0)], { year: 2026, month: 11 }, TODAY)!;
    expect(decompose(zero, side(10))).toMatchObject({
      revenue: -1000n,
      pairs: -1000n,
      volumeEffect: -1000n,
      ticketEffect: 0n,
      ticket: null,
      adsPerPair: null,
    });
  });
});
