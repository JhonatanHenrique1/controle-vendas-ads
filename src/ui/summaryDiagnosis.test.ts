import { expect, it } from "vitest";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { summaryDiagnosis } from "./summaryDiagnosis";

it("dá a linha do mês contra o anterior e nada quando falta com o que comparar", () => {
  const base = sampleBase();
  expect(summaryDiagnosis(base, "alfa", { year: 2026, month: 11 }, TODAY)).toMatch(/^Faturamento (subiu|caiu|ficou)/);
  expect(summaryDiagnosis(base, "alfa", { year: 2026, month: 12 }, TODAY)).toMatch(/^Pelo ritmo diário, faturamento/);
  expect(summaryDiagnosis({ ...base, records: [] }, "alfa", { year: 2026, month: 11 }, TODAY)).toBeNull();
});
