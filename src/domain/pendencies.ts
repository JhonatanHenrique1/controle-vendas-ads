import type { Client } from "./client";
import { recordCutoff } from "./cutoff";
import { marketplaceName, savedRecord, type Marketplace, type MarketRecord, type Workspace } from "./marketplace";
import { comparePeriods, previousPeriod, samePeriod, type CalendarDay, type Period } from "./period";

/** Dias sem atualizar que o mês em andamento pode ter antes de virar pendência. */
const TOLERANCE_DAYS = 3;

/**
 * - missing: vendeu no mês anterior e não tem lançamento neste;
 * - behind: mês em andamento com totais parados há dias;
 * - unclosed: mês encerrado salvo sem os últimos dias.
 */
export type Pendency = {
  readonly client: Client;
  readonly period: Period;
  readonly kind: "missing" | "behind" | "unclosed";
  /** Último dia dos totais salvos; `null` quando não há lançamento. */
  readonly throughDay: number | null;
  readonly markets: readonly { id: string; name: string }[];
};

/** Canal lançado com zero não vendeu no mês: não é cobrado. */
const isEmpty = (r: MarketRecord) => r.pairsSold === 0 && r.revenueCents === 0 && r.adsSpendCents === 0;

/** O que falta lançar em todos os clientes, na ordem deles e do mês mais novo para o mais antigo. */
export function listPendencies(base: Workspace, today: CalendarDay): Pendency[] {
  const current: Period = { year: today.year, month: today.month };
  const yesterday = today.day - 1;
  const due = yesterday >= TOLERANCE_DAYS ? [current, previousPeriod(current)] : [previousPeriod(current)];

  return base.clients.flatMap(client => {
    const found: Pendency[] = [];
    const add = (market: Marketplace, period: Period, kind: Pendency["kind"], throughDay: number | null) => {
      const item = { id: market.id, name: marketplaceName(market) };
      const same = found.findIndex(p => p.kind === kind && p.throughDay === throughDay && samePeriod(p.period, period));
      if (same < 0) found.push({ client, period, kind, throughDay, markets: [item] });
      else found[same] = { ...found[same]!, markets: [...found[same]!.markets, item] };
    };
    const hasRecord = (period: Period) => base.records.some(r => r.clientId === client.id && samePeriod(r, period));

    for (const market of base.marketplaces.filter(m => m.clientId === client.id)) {
      for (const period of due) {
        const before = savedRecord(base, client.id, market.id, previousPeriod(period));
        const sold = before !== null && !isEmpty(before);
        // O total antigo, sem canal, costuma continuar nos canais novos: só cobra se o mês está vazio.
        const replaced = market.kind === "legacy" && hasRecord(period);
        if (sold && !replaced && !savedRecord(base, client.id, market.id, period)) add(market, period, "missing", null);
      }
      for (const record of base.records.filter(
        r => r.clientId === client.id && r.marketplaceId === market.id && !isEmpty(r),
      )) {
        const { kind, days } = recordCutoff(record, today);
        const period = { year: record.year, month: record.month };
        if (kind === "stale" && yesterday - days! >= TOLERANCE_DAYS) add(market, period, "behind", days);
        if (kind === "incomplete" && record.year >= today.year - 1) add(market, period, "unclosed", days);
      }
    }
    return found.sort((a, b) => comparePeriods(b.period, a.period) || (a.throughDay ?? 0) - (b.throughDay ?? 0));
  });
}
