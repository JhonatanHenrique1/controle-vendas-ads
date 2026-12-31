import type { Client } from "./client";
import { recordCutoff } from "./cutoff";
import { GENERAL, scopedRecords, type Workspace } from "./marketplace";
import { buildMonthView, type MonthView } from "./metrics";
import { latestPeriod } from "./openingPeriod";
import { formatDayMonth, previousPeriod, samePeriod, type CalendarDay, type Period } from "./period";
import { ratio, type Ratio } from "./ratio";
import { findRecord, type MonthlyRecord } from "./record";

const MONTHS_SHOWN = 6;

type Amounts = Pick<MonthlyRecord, "pairsSold" | "revenueCents" | "adsSpendCents">;

export type ClientOverview = {
  readonly client: Client;
  readonly view: MonthView;
  /** Gasto em Ads ÷ faturamento no mês e no anterior. */
  readonly share: Ratio | null;
  readonly previousShare: Ratio | null;
  /** Do mais antigo para o escolhido; `null` = sem lançamento. */
  readonly months: readonly { period: Period; revenueCents: number | null; partial: boolean }[];
};

/** Gasto em Ads ÷ faturamento total, a conta do Retorno s/ Ads invertida. Sem faturamento não existe percentual. */
export function adsShare(record: Amounts | null): Ratio | null {
  return record === null || record.revenueCents === 0 ? null : ratio(record.adsSpendCents, record.revenueCents);
}

/** Todos os clientes no mês, com as mesmas contas do painel mensal. */
export function clientOverviews(base: Workspace, period: Period, today: CalendarDay): ClientOverview[] {
  const months: Period[] = [];
  for (let month = period; months.length < MONTHS_SHOWN; month = previousPeriod(month)) months.unshift(month);
  return base.clients.map(client => {
    const records = scopedRecords(base, client.id, GENERAL);
    const view = buildMonthView(records, period, today);
    return {
      client,
      view,
      share: adsShare(view.record),
      previousShare: adsShare(view.previousRecord),
      months: months.map(month => {
        const record = findRecord(records, month);
        return {
          period: month,
          revenueCents: record?.revenueCents ?? null,
          partial: record !== null && recordCutoff(record, today).kind !== "complete",
        };
      }),
    };
  });
}

/** Soma dos clientes com lançamento; `null` quando nenhum tem. */
export function homeTotals(items: readonly ClientOverview[]): Amounts | null {
  const records = items.flatMap(item => item.view.record ?? []);
  if (records.length === 0) return null;
  const sum = (field: keyof Amounts) => records.reduce((total, record) => total + record[field], 0);
  return { pairsSold: sum("pairsSold"), revenueCents: sum("revenueCents"), adsSpendCents: sum("adsSpendCents") };
}

/** Até que dia os totais valem. Clientes com datas diferentes não têm um dia único. */
export function totalsNote(items: readonly ClientOverview[], period: Period): string {
  const cutoffs = items.flatMap(item => item.view.cutoff ?? []);
  if (cutoffs.length === 0) return "Nenhum cliente tem lançamento neste mês.";
  const first = cutoffs[0]!;
  const sameDay = first.days !== null && cutoffs.every(cutoff => cutoff.days === first.days);
  let text = "Cada cliente está salvo até um dia diferente. A data aparece em cada um.";
  if (cutoffs.every(cutoff => cutoff.kind === "complete")) text = "Mês completo.";
  else if (sameDay && first.days! > 0)
    text = `Totais até ${formatDayMonth({ day: first.days!, month: period.month })}.`;
  const missing = items.length - cutoffs.length;
  if (missing === 0) return text;
  return `${text} ${missing} ${missing === 1 ? "cliente" : "clientes"} sem lançamento neste mês.`;
}

/** Abre no mês atual; enquanto ele está vazio, no último mês lançado. */
export function homePeriod(records: readonly Period[], today: Period): Period {
  const current = { year: today.year, month: today.month };
  return records.some(record => samePeriod(record, current)) ? current : (latestPeriod(records) ?? current);
}
