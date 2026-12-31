import { describe, expect, it } from "vitest";
import { REPORT_INDICATORS } from "../domain/performanceReport";
import { indicatorLabel, indicators } from "./indicators";

const screens = import.meta.glob(
  [
    "../components/{ClientComparison,ClientMonthChart,ClientStoreTable,HistoryTable,MetricsPanel,ProjectionSummary}.tsx",
    "../components/{StoreConsolidated,StoreFilters,StoreTotals}.tsx",
    "../components/{YearChart,YearHead,YearMonthTable,YearSummary,YearTiles}.tsx",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

describe("nome único de cada indicador", () => {
  it("é o mesmo dos relatórios, na ordem pedida pela tela", () => {
    expect(indicators("pairs", "adsPerPair", "ticketPerPair")).toEqual([
      { id: "pairs", label: "Pares vendidos", unit: "pairs" },
      { id: "adsPerPair", label: "Ads por par", unit: "adsPerPair" },
      { id: "ticketPerPair", label: "Ticket médio por par", unit: "revenue" },
    ]);
    for (const { id, label } of REPORT_INDICATORS) expect(indicatorLabel(id)).toBe(label);
  });

  it("nenhuma destas telas escreve o próprio nome de indicador", () => {
    expect(Object.keys(screens)).toHaveLength(14);
    for (const [file, source] of Object.entries(screens)) {
      expect(source, file).not.toMatch(/label: "(Pares|Valor|Faturamento|Gasto|Retorno s\/ Ads|Ads|Média|Ticket)/);
      expect(source, file).not.toMatch(/Valor Vendido|Valor Gasto por Par|Média Diária|Média de Pares\/Dia|Gasto Ads/);
    }
  });
});
