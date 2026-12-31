import { describe, expect, it } from "vitest";
import type { DailyRecord } from "../domain/weekly";
import { draftIsDirty, makeDraft, mustReload } from "../ui/weekDraft";

const START = "2026-12-14";
const saved: DailyRecord = {
  clientId: "a",
  marketplaceId: "a-0",
  date: START,
  pairsSold: 1250,
  revenueCents: 125_000,
  adsSpendCents: 4_200,
};

/** Repete o que a tela faz a cada tecla: guarda o texto e decide se relê o que está salvo. */
function type(field: "pairs" | "revenue", texts: string[], source = [saved]): string[] {
  let draft = makeDraft(START, source);
  return texts.map(text => {
    draft = draft.map(row => (row.date === START ? { ...row, [field]: text } : row));
    if (mustReload(draftIsDirty(START, draft, source), source, source)) draft = makeDraft(START, source);
    return draft[0]![field];
  });
}

describe("digitação na semana", () => {
  it("digitar por cima do valor salvo não reescreve o campo", () => {
    const revenue = ["1", "12", "125", "1250", "12500", "12500,", "12500,5"];
    expect(type("revenue", revenue)).toEqual(revenue);
    const pairs = ["1", "12", "125", "1250", "12500"];
    expect(type("pairs", pairs)).toEqual(pairs);
  });

  it("apagar letra por letra esvazia o campo", () => {
    const erasing = ["1.250,0", "1.250,", "1.250", "1.25", "1.2", "1.", "1", ""];
    expect(type("revenue", erasing)).toEqual(erasing);
  });

  it("texto equivalente ao salvo não conta como alteração", () => {
    const draft = makeDraft(START, [saved]).map(row => (row.date === START ? { ...row, revenue: "1250" } : row));
    expect(draftIsDirty(START, draft, [saved])).toBe(false);
    expect(
      draftIsDirty(
        START,
        draft.map(row => ({ ...row, pairs: "" })),
        [saved],
      ),
    ).toBe(true);
  });
});

describe("valores salvos que mudam com a semana aberta", () => {
  const changed = [{ ...saved, pairsSold: 1300 }];
  it("entram quando não há alteração pendente", () => {
    expect(mustReload(false, [saved], changed)).toBe(true);
    expect(mustReload(false, [saved], [])).toBe(true);
  });
  it("não apagam o que está sendo digitado", () => expect(mustReload(true, [saved], changed)).toBe(false));
  it("a mesma base em outra ordem não recarrega", () => {
    const other = { ...saved, date: "2026-12-15" };
    expect(mustReload(false, [saved, other], [other, saved])).toBe(false);
  });
});
