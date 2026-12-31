import { describe, expect, it } from "vitest";
import { formatMetric } from "../domain/format";
import { computeMetrics } from "../domain/metrics";

/** Código de telas, relatórios e domínio, sem os testes. */
const sources = import.meta.glob(["../**/*.{ts,tsx}", "!../**/*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const plain = (text: string) => text.replace(/ /g, " ");

describe("Retorno s/ Ads", () => {
  it("mantém a nomenclatura em telas e PDFs", () => {
    for (const file of [
      "../domain/performanceReport.ts",
      "../components/MetricsPanel.tsx",
      "../components/HistoryTable.tsx",
      "../components/StoreConsolidated.tsx",
      "../reports/performancePdf.ts",
      "../reports/weeklyPdf.ts",
    ]) {
      expect(sources[file], file).toContain("Retorno s/ Ads");
    }
    expect(sources["../reports/performancePdf.ts"]).toContain("ROAS Global");
  });

  it("a ajuda diz que a conta usa o faturamento total, inclui vendas orgânicas e não é lucro", () => {
    expect(sources["../components/MetricsPanel.tsx"]).toContain(
      'roas: "Faturamento total ÷ gasto em Ads, ambos informados por você. Inclui vendas orgânicas e patrocinadas. Não mede a receita atribuída exclusivamente aos anúncios nem o lucro."',
    );
    expect(sources["../components/MarketplaceComparison.tsx"]?.replace(/\s+/g, " ")).toContain(
      "Retorno s/ Ads divide o faturamento total pelo gasto em Ads e inclui vendas orgânicas.",
    );
  });

  it("faturamento de R$ 1.000 e Ads de R$ 100 dão 10,00x", () => {
    const metrics = computeMetrics(
      { year: 2026, month: 10, pairsSold: 20, revenueCents: 100_000, adsSpendCents: 10_000 },
      { year: 2030, month: 1, day: 1 },
    );
    expect(plain(formatMetric("roas", metrics.roas))).toBe("10,00x");
  });
});
