import { describe, expect, it } from "vitest";
import { checkEntry } from "./entryCheck";
import type { MonthlyRecord } from "./record";

const TODAY = { year: 2026, month: 12, day: 14 };
const rec = (month: number, pairsSold: number, reais: number, ads = 0, throughDay?: number): MonthlyRecord => ({
  year: 2026,
  month,
  pairsSold,
  revenueCents: reais * 100,
  adsSpendCents: ads * 100,
  ...(throughDay === undefined ? {} : { throughDay }),
});
// Valor por par de costume: R$ 70.
const HISTORY = [rec(9, 100, 7000, 100), rec(10, 100, 7200, 100), rec(11, 100, 6800, 100)];
const check = (next: MonthlyRecord, saved: MonthlyRecord | null = null, history = HISTORY) =>
  checkEntry(next, saved, saved ? [...history, saved] : history, TODAY).map(text => text.replaceAll("\u00a0", " "));

describe("conferência antes de salvar", () => {
  it("valor normal passa sem pergunta", () => {
    expect(check(rec(12, 50, 3500, 50, 13))).toEqual([]);
    expect(check(rec(12, 60, 4200, 70, 13), rec(12, 50, 3500, 50, 10))).toEqual([]);
  });

  it("faturamento sem a vírgula dos centavos", () => {
    expect(check(rec(12, 50, 350_000, 50, 13))).toEqual([
      "O faturamento dá R$ 7.000,00 por par. O costume é R$ 70,00.",
    ]);
  });

  it("faturamento com um dígito a menos, ou pares com um a mais", () => {
    expect(check(rec(12, 50, 350, 5, 13))).toEqual(["O faturamento dá R$ 7,00 por par. O costume é R$ 70,00."]);
    expect(check(rec(12, 500, 3500, 50, 13))).toHaveLength(1);
  });

  it("o costume é o dos últimos seis meses antes do lançado, sem poucos pares", () => {
    const old = [1, 2, 3].map(month => rec(month, 100, 20_000));
    const recent = [4, 5, 6, 7, 8, 9].map(month => rec(month, 100, 7000));
    expect(check(rec(12, 50, 3500, 0, 13), null, [...old, ...recent, rec(10, 2, 2000)])).toEqual([]);
    // Meses depois do lançado não contam; sem histórico, não há o que comparar.
    expect(check(rec(9, 50, 350_000), null, [rec(11, 100, 7000)])).toEqual([]);
    expect(check(rec(12, 2, 2000, 0, 13))).toEqual([]);
  });

  it("pares sem faturamento e faturamento sem pares", () => {
    expect(check(rec(12, 50, 0, 0, 13))).toEqual(["Há 50 pares vendidos e nenhum faturamento."]);
    expect(check(rec(12, 0, 3500, 0, 13))).toEqual(["Há faturamento e nenhum par vendido."]);
    expect(check(rec(12, 0, 0, 0, 13))).toEqual([]);
  });

  it("o aviso de pares sem faturamento concorda com a quantidade", () => {
    expect(check(rec(12, 1, 0, 0, 13))).toEqual(["Há 1 par vendido e nenhum faturamento."]);
    expect(check(rec(12, 2, 0, 0, 13))).toEqual(["Há 2 pares vendidos e nenhum faturamento."]);
    expect(check(rec(12, 1250, 0, 0, 13))).toEqual(["Há 1.250 pares vendidos e nenhum faturamento."]);
    // Zero pares: com faturamento vale o aviso inverso; com três zeros, o mês sem movimento passa direto.
    expect(check(rec(12, 0, 660, 0, 13))).toEqual(["Há faturamento e nenhum par vendido."]);
    expect(check(rec(12, 0, 0, 0, 13))).toEqual([]);
  });

  it("o singular aparece junto dos outros avisos do mesmo lançamento", () => {
    expect(check(rec(11, 1, 0, 0), rec(11, 11, 660, 22))).toEqual([
      "Há 1 par vendido e nenhum faturamento.",
      "O acumulado diminuiu: pares de 11 para 1, faturamento de R$ 660,00 para R$ 0,00 e Ads de R$ 22,00 para R$ 0,00.",
    ]);
  });

  it("acumulado que diminuiu com a data igual ou mais nova", () => {
    expect(check(rec(12, 40, 2800, 50, 13), rec(12, 50, 3500, 50, 10))).toEqual([
      "O acumulado diminuiu: pares de 50 para 40 e faturamento de R$ 3.500,00 para R$ 2.800,00.",
    ]);
    // Voltar para uma data anterior diminui mesmo.
    expect(check(rec(12, 40, 2800, 50, 8), rec(12, 50, 3500, 50, 10))).toEqual([]);
  });

  it("Ads esquecido no valor antigo", () => {
    expect(check(rec(12, 60, 4200, 50, 13), rec(12, 50, 3500, 50, 10))).toEqual([
      "O gasto em Ads continua R$ 50,00, igual ao de 10/12.",
    ]);
    expect(check(rec(12, 60, 4200, 0, 13), rec(12, 50, 3500, 0, 10))).toEqual([]);
  });

  it("Ads alto demais para o faturamento", () => {
    expect(check(rec(12, 50, 3500, 1000, 13))).toEqual(["O gasto em Ads é 28,6% do faturamento."]);
  });

  it("sem mudança de valor não pergunta de novo", () => {
    expect(check(rec(12, 50, 350_000, 50, 13), rec(12, 50, 350_000, 50, 13))).toEqual([]);
  });
});
