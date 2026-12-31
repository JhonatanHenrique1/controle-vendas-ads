import { describe, expect, it } from "vitest";
import { cutoffQuestion } from "./cutoff";

const today = { year: 2026, month: 12, day: 14 };
const DEC = { year: 2026, month: 12 },
  NOV = { year: 2026, month: 11 };
const values = { pairsSold: 100, revenueCents: 1_000_00, adsSpendCents: 50_00 };
const saved = { ...DEC, ...values, throughDay: 5 };
const typed = { ...DEC, ...values, pairsSold: 260 };

describe("perguntar até que dia vão os totais", () => {
  it("pergunta quando os totais mudaram e a data ficou para trás", () => {
    expect(cutoffQuestion(DEC, today, null, saved, typed)).toEqual({ saved: 5, latest: 13, fullMonth: false });
  });
  it("mês encerrado salvo pela metade sugere o mês inteiro", () => {
    expect(cutoffQuestion(NOV, today, null, { ...saved, ...NOV, throughDay: 29 }, { ...typed, ...NOV })).toEqual({
      saved: 29,
      latest: 30,
      fullMonth: true,
    });
  });
  it("não pergunta quando a pessoa já escolheu a data", () => {
    expect(cutoffQuestion(DEC, today, 5, saved, typed)).toBeNull();
    expect(cutoffQuestion(DEC, today, 13, saved, typed)).toBeNull();
  });
  it("não pergunta com valores iguais, data em dia, sem data ou em mês novo", () => {
    expect(cutoffQuestion(DEC, today, null, saved, { ...DEC, ...values })).toBeNull();
    expect(cutoffQuestion(DEC, today, null, { ...saved, throughDay: 13 }, typed)).toBeNull();
    expect(cutoffQuestion(DEC, today, null, { ...DEC, ...values }, typed)).toBeNull();
    expect(cutoffQuestion(NOV, today, null, { ...NOV, ...values }, { ...typed, ...NOV })).toBeNull();
    expect(cutoffQuestion(DEC, today, null, null, typed)).toBeNull();
  });
  it("data salva à frente de ontem (relógio ajustado) não gera pergunta", () => {
    expect(cutoffQuestion(DEC, today, null, { ...saved, throughDay: 20 }, typed)).toBeNull();
  });
});
