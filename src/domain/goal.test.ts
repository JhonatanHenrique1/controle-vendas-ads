import { describe, expect, it } from "vitest";
import { goalKey, goalProgress, previousGoal } from "./goal";
import type { Workspace } from "./marketplace";

const TODAY = { year: 2026, month: 12, day: 14 };
const DEC = { year: 2026, month: 12 };
const NOV = { year: 2026, month: 11 };
const base = (goals: Workspace["goals"], throughDay = 10, second?: number): Workspace => ({
  schemaVersion: 4,
  clients: [{ id: "a", name: "Loja" }],
  marketplaces: ["m", "n"].map(id => ({ id, clientId: "a", name: id, kind: "marketplace" as const })),
  records: [
    { clientId: "a", marketplaceId: "m", ...DEC, pairsSold: 10, revenueCents: 1_000_000, adsSpendCents: 0, throughDay },
    ...(second
      ? [
          {
            clientId: "a",
            marketplaceId: "n",
            ...DEC,
            pairsSold: 1,
            revenueCents: 100,
            adsSpendCents: 0,
            throughDay: second,
          },
        ]
      : []),
    {
      clientId: "a",
      marketplaceId: "m",
      ...NOV,
      pairsSold: 10,
      revenueCents: 2_000_000,
      adsSpendCents: 0,
      throughDay: 30,
    },
  ],
  limits: {},
  dailyRecords: [],
  ...(goals ? { goals } : {}),
});

describe("meta do mês", () => {
  it("sem meta não há progresso", () => expect(goalProgress(base(undefined), "a", DEC, TODAY)).toBeNull());
  it("mostra o ritmo e quanto falta por dia, contando os dias que os totais não cobrem", () => {
    // R$ 10.000 em 10 dias: fecha em R$ 31.000. Para R$ 52.000 faltam R$ 42.000 em 21 dias.
    expect(goalProgress(base({ [goalKey("a", DEC)]: 5_200_000 }), "a", DEC, TODAY)).toMatchObject({
      goalCents: 5_200_000,
      revenueCents: 1_000_000,
      missingCents: 4_200_000,
      daysLeft: 21,
      closing: { num: 31_000_000n, den: 10n },
      perDay: { num: 4_200_000n, den: 21n },
      state: "behind",
    });
    expect(goalProgress(base({ [goalKey("a", DEC)]: 3_100_000 }), "a", DEC, TODAY)?.state).toBe("onTrack");
  });
  it("meta alcançada e mês encerrado", () => {
    expect(goalProgress(base({ [goalKey("a", DEC)]: 1_000_000 }), "a", DEC, TODAY)).toMatchObject({
      state: "reached",
      missingCents: 0,
    });
    expect(goalProgress(base({ [goalKey("a", NOV)]: 2_500_000 }), "a", NOV, TODAY)).toMatchObject({
      state: "missed",
      missingCents: 500_000,
      perDay: null,
    });
  });
  it("sem ritmo quando os canais têm datas diferentes", () => {
    expect(goalProgress(base({ [goalKey("a", DEC)]: 5_200_000 }, 10, 8), "a", DEC, TODAY)).toMatchObject({
      state: "unknown",
      closing: null,
      perDay: null,
    });
  });
  it("sugere a última meta anterior do cliente", () => {
    const goals = { [goalKey("a", NOV)]: 5, [goalKey("a", { year: 2026, month: 9 })]: 3, [goalKey("b", DEC)]: 9 };
    expect(previousGoal(base(goals), "a", DEC)).toBe(5);
    expect(previousGoal(base(goals), "a", { year: 2026, month: 9 })).toBeNull();
  });
  it("o marcador de ritmo compara o mês decorrido com a meta já feita", () => {
    // 10 de 31 dias (32,3% do mês) e 19,2% da meta: 13 pontos atrás, longe do ritmo.
    const far = goalProgress(base({ [goalKey("a", DEC)]: 5_200_000 }), "a", DEC, TODAY)!;
    expect(far.elapsed).toEqual({ num: 10n, den: 31n });
    expect(far.pace).toBe("far");
    // Para chegar, precisa vender por dia 2x o que vende hoje: (42.000 ÷ 21) ÷ (10.000 ÷ 10).
    expect(far.requiredPace!.num).toBe(2n * far.requiredPace!.den);
    // 25% da meta com 32,3% do mês: 7 pontos atrás, perto do ritmo.
    expect(goalProgress(base({ [goalKey("a", DEC)]: 4_000_000 }), "a", DEC, TODAY)?.pace).toBe("near");
    expect(goalProgress(base({ [goalKey("a", DEC)]: 3_100_000 }), "a", DEC, TODAY)).toMatchObject({
      pace: "ahead",
      state: "onTrack",
    });
  });
  it("sem ritmo conhecido não há marcador", () => {
    expect(goalProgress(base({ [goalKey("a", DEC)]: 1_000_000 }), "a", DEC, TODAY)).toMatchObject({
      elapsed: null,
      pace: null,
      requiredPace: null,
    });
    expect(goalProgress(base({ [goalKey("a", DEC)]: 5_200_000 }, 10, 8), "a", DEC, TODAY)).toMatchObject({
      elapsed: null,
      pace: null,
    });
  });
});
