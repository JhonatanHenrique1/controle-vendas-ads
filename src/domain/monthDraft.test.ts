import { describe, expect, it } from "vitest";
import { canonicalField, draftFromRecord, isDirty, nextEmptyPeriod, validateDraft } from "./monthDraft";

const OCT = { year: 2026, month: 10 };
const record = { ...OCT, pairsSold: 1250, revenueCents: 8_125_000, adsSpendCents: 1_062_500 };

describe("rascunho do mês", () => {
  it("mês salvo abre com os valores formatados e sem alteração pendente", () => {
    const draft = draftFromRecord(record);
    expect(draft).toEqual({ pairs: "1.250", revenue: "81.250,00", ads: "10.625,00" });
    expect(isDirty({ draftSource: record, draft })).toBe(false);
  });

  it("outra forma de escrever o mesmo valor não conta como alteração", () => {
    expect(isDirty({ draftSource: record, draft: { ...draftFromRecord(record), revenue: "R$ 81250,00" } })).toBe(false);
    expect(isDirty({ draftSource: record, draft: { ...draftFromRecord(record), revenue: "81.250,01" } })).toBe(true);
    expect(isDirty({ draftSource: record, draft: { ...draftFromRecord(record), ads: "" } })).toBe(true);
  });

  it("mês novo só tem alteração quando algum campo foi preenchido", () => {
    expect(isDirty({ draftSource: null, draft: draftFromRecord(null) })).toBe(false);
    expect(isDirty({ draftSource: null, draft: { pairs: " ", revenue: "", ads: "0" } })).toBe(true);
  });

  it("formata ao sair do campo sem mudar o valor, e devolve o motivo quando não entende", () => {
    expect(canonicalField("revenue", "R$ 81250,00")).toEqual({ text: "81.250,00" });
    expect(canonicalField("pairs", "1300")).toEqual({ text: "1.300" });
    expect(canonicalField("pairs", "1,5")).toHaveProperty("error");
  });

  it("campo vazio não vira zero", () => {
    const result = validateDraft({ pairs: "", revenue: "-10", ads: "0" }, OCT);
    expect(result.ok).toBe(false);
    expect(!result.ok && Object.keys(result.errors)).toEqual(["pairs", "revenue"]);
  });

  it("validação gera apenas os totais do mês", () => {
    expect(validateDraft({ pairs: "1.250", revenue: "R$ 81.250,00", ads: "10.625,00" }, OCT)).toEqual({
      ok: true,
      record,
    });
  });
});

describe("atalho para novo mês", () => {
  it("encontra a próxima competência livre, inclusive na virada do ano", () => {
    expect(nextEmptyPeriod([record, { ...record, month: 11 }], OCT)).toEqual({ year: 2026, month: 12 });
    expect(nextEmptyPeriod([], { year: 2026, month: 12 })).toEqual({ year: 2027, month: 1 });
  });
  it("no último mês permitido procura uma competência anterior livre", () => {
    expect(nextEmptyPeriod([], { year: 2200, month: 12 })).toEqual({ year: 2200, month: 11 });
  });
});
