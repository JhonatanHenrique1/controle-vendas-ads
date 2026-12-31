import { expect, it } from "vitest";
import { ratio } from "../domain/ratio";
import type { GoalProgress } from "../domain/goal";
import { describeGoal, describePace } from "./goalText";

const behind: GoalProgress = {
  goalCents: 5_200_000,
  revenueCents: 1_000_000,
  missingCents: 4_200_000,
  daysLeft: 21,
  closing: ratio(31_000_000, 10),
  perDay: ratio(4_200_000, 21),
  state: "behind",
  elapsed: ratio(10, 31),
  pace: "far",
  requiredPace: ratio(24, 10),
};

it("atrás da meta, diz quantas vezes o ritmo atual é preciso", () => {
  expect(describeGoal(behind)).toMatch(
    /abaixo da meta\. Faltam R\$\s42\.000,00: R\$\s2\.000,00 por dia em 21 dias, 2,4x o ritmo atual\.$/,
  );
});

it("no ritmo, a frase não fala em acelerar", () => {
  expect(describeGoal({ ...behind, state: "onTrack", pace: "ahead" })).not.toContain("ritmo atual.");
});

it("o marcador é descrito para quem não vê a barra", () => {
  expect(describePace(behind)).toBe("32,3% do mês decorrido");
  expect(describePace({ ...behind, elapsed: null })).toBeNull();
});
