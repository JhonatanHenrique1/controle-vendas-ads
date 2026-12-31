import { compareStoreTotals, consolidateRange, previousStoreRange, type monthlySlices } from "../domain/consolidated";
import type { Workspace } from "../domain/marketplace";
import type { MetricId, MetricValue } from "../domain/metrics";
import { periodKey, type CalendarDay } from "../domain/period";
import { rankPodium } from "../domain/podium";

export const magnitude = (metric?: MetricValue) =>
  metric?.defined ? Number(metric.value.num) / Number(metric.value.den) : 0;

/** Total de cada cliente em cada mês, com a variação contra o mês anterior. */
export function clientMonths(
  base: Workspace,
  slices: ReturnType<typeof monthlySlices>,
  stores: ReadonlySet<string>,
  today: CalendarDay,
) {
  const byClient = new Map(base.clients.map(client => [client.id, new Set<string>()]));
  for (const marketplace of base.marketplaces)
    if (stores.has(marketplace.id)) byClient.get(marketplace.clientId)?.add(marketplace.id);
  const scopedByClient = new Map(
    base.clients.map(client => [
      client.id,
      { ...base, records: [] as Workspace["records"], dailyRecords: [] as Workspace["dailyRecords"] },
    ]),
  );
  for (const record of base.records) scopedByClient.get(record.clientId)?.records.push(record);
  for (const record of base.dailyRecords) scopedByClient.get(record.clientId)?.dailyRecords.push(record);
  return slices.map(slice => ({
    ...slice,
    key: periodKey(slice.period),
    entries: base.clients.map(client => {
      const included = byClient.get(client.id)!;
      const scoped = scopedByClient.get(client.id)!;
      const current = consolidateRange(scoped, included, slice.range, today).combined;
      const previous =
        slice.range.kind === "months"
          ? consolidateRange(scoped, included, previousStoreRange(slice.range), today).combined
          : null;
      return { client, current, previous, trend: compareStoreTotals(current, previous) };
    }),
  }));
}

/** Só os meses e clientes marcados, com o pódio do indicador em cada mês. */
export function chartPanels(
  months: ReturnType<typeof clientMonths>,
  activeMonths: readonly string[],
  activeClients: readonly string[],
  indicator: MetricId,
) {
  return months
    .filter(month => activeMonths.includes(month.key))
    .map(month => {
      const entries = month.entries.filter(entry => activeClients.includes(entry.client.id));
      return {
        ...month,
        entries,
        podium: rankPodium(
          indicator,
          entries.map(entry => ({ id: entry.client.id, value: entry.current?.metrics[indicator] })),
        ),
      };
    });
}
export type ChartPanel = ReturnType<typeof chartPanels>[number];

/** Maior valor entre todos os gráficos, para a escala comum; sem valor positivo, `undefined`. */
export function largestValue(panels: readonly ChartPanel[], indicator: MetricId): MetricValue | undefined {
  return panels
    .flatMap(panel => panel.entries)
    .reduce<MetricValue | undefined>((best, entry) => {
      const value = entry.current?.metrics[indicator];
      return magnitude(value) > magnitude(best) ? value : best;
    }, undefined);
}

export function podiumNote(indicator: MetricId): string {
  if (indicator === "ads")
    return "Gasto em Ads não define um vencedor. Selecione Retorno s/ Ads ou Ads por par para comparar eficiência.";
  const rule = indicator === "adsPerPair" ? "Menor Ads por par vence" : "Maior valor vence";
  return `${rule}, entre os clientes selecionados. O pódio usa os valores cadastrados de cada mês; períodos parciais estão identificados. Empates compartilham a colocação.`;
}
