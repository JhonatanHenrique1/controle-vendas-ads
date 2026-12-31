import { formatMetric, formatMoney, formatVariation, formatAverage } from "./format";
import { ratio } from "./ratio";
import type { WeeklySummary } from "./weekly";
import { count } from "../ui/texts";

export function weeklyInsights(summary: WeeklySummary): string[] {
  const insights: string[] = [];
  const leader = summary.byMarket.find(m => m.total.count > 0);
  if (leader) {
    const share =
      summary.total.revenue > 0n
        ? ` (${formatAverage(ratio(leader.total.revenue * 100n, summary.total.revenue))}% do faturamento informado)`
        : "";
    insights.push(
      `Maior faturamento informado: ${leader.name}, ${formatMoney(leader.total.revenue)}${share}, em ${count(leader.total.days, "dia registrado", "dias registrados")}.`,
    );
  }
  const declines = summary.byMarket
    .filter(m => m.comparison.changes.revenue.available && m.comparison.changes.revenue.tenthsOfPercent < 0n)
    .sort((a, b) => {
      const av = a.comparison.changes.revenue,
        bv = b.comparison.changes.revenue;
      return av.available && bv.available
        ? av.tenthsOfPercent < bv.tenthsOfPercent
          ? -1
          : av.tenthsOfPercent > bv.tenthsOfPercent
            ? 1
            : 0
        : 0;
    });
  for (const market of declines.slice(0, 2)) {
    const change = market.comparison.changes.revenue;
    if (change.available)
      insights.push(
        `Atenção ao faturamento de ${market.name}: ${formatVariation(change.tenthsOfPercent)} em ${count(market.comparison.days, "dia comparável", "dias comparáveis")}. Revise a operação e as ofertas antes de ajustar o investimento.`,
      );
  }
  const higherCost = summary.byMarket.find(
    m => m.comparison.changes.adsPerPair.available && m.comparison.changes.adsPerPair.tenthsOfPercent > 0n,
  );
  if (higherCost) {
    const change = higherCost.comparison.changes.adsPerPair;
    if (change.available)
      insights.push(
        `${higherCost.name}: Ads por par de ${formatMetric("adsPerPair", higherCost.total.metrics!.adsPerPair)}, com alta de ${formatVariation(change.tenthsOfPercent)} nos dias comparáveis. Vale revisar a eficiência dos anúncios; o indicador não mede lucro.`,
      );
  }
  if (summary.comparison.cells === 0)
    insights.push(
      "Não há marketplace/dia registrado nas duas semanas para comparar. Preencha a semana anterior para identificar altas e quedas sem estimar dias ausentes.",
    );
  if (summary.rows.length < summary.expectedCells)
    insights.push(
      `Cobertura parcial: ${summary.rows.length} de ${summary.expectedCells} registros possíveis de marketplace/dia. Campo vazio significa dado não informado; zero precisa ser registrado explicitamente.`,
    );
  if (!summary.rows.length)
    insights.push("Escolha um marketplace e registre o primeiro dia da semana para começar o relatório.");
  return insights;
}
