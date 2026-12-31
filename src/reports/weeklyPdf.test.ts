import { describe, expect, it } from "vitest";
import { GENERAL } from "../domain/marketplace";
import { buildWeeklySummary } from "../domain/weekly";
import { sampleBase } from "../testing/sampleBase";
import { pdfText } from "./pdfText";
import { createWeeklyPdf } from "./weeklyPdf";

async function print(start: string, scope = GENERAL) {
  const base = sampleBase();
  const pdf = createWeeklyPdf(
    base,
    "alfa",
    scope === GENERAL ? "Todos os marketplaces" : "Shopee",
    buildWeeklySummary(base, "alfa", scope, start),
    new Date(2026, 11, 14, 9),
  );
  return (await pdfText(pdf)).flat().join(" ");
}

describe("PDF da semana", () => {
  it("concorda com a quantidade de registros e dias comparados", async () => {
    const one = await print("2026-12-14", "alfa-0");
    expect(one).toContain("somente 1 registro de marketplace/dia presente nas duas semanas (1 dia distinto).");
    expect(one).toContain("1/7 dias; 1 comparável");
    const two = await print("2026-12-14");
    expect(two).toContain("somente 2 registros de marketplace/dia presentes nas duas semanas (1 dia distinto).");
    const none = await print("2026-12-07");
    expect(none).toContain("somente 0 registros de marketplace/dia presentes nas duas semanas (0 dias distintos).");
    expect(none).toContain("3/7 dias; 0 comparáveis");
  });

  it("imprime os totais informados da semana", async () => {
    const text = await print("2026-12-07");
    for (const value of ["93", "R$ 5.952,00", "R$ 294,00", "20,24x"]) expect(text).toContain(value);
  });
});
