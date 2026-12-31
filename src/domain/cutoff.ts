import { comparePeriods, daysInMonth, samePeriod, type CalendarDay, type Period } from "./period";
import { sameRecordValues, type MonthlyRecord } from "./record";

/**
 * Data de corte: até que dia do mês os totais de um lançamento valem.
 * - complete: mês encerrado com o mês inteiro (ou salvo antes de existir data de corte);
 * - incomplete: mês encerrado salvo só até um dia anterior ao último;
 * - saved: mês em andamento salvo até ontem;
 * - stale: mês em andamento salvo até um dia anterior a ontem (faltou atualizar);
 * - assumed: mês em andamento salvo sem data; supõe até ontem, preservando a incerteza;
 * - future: mês que ainda não começou;
 * - mixed: consolidado de canais salvos com datas diferentes (sem divisor único).
 * - ahead: a data salva é posterior a ontem, por exemplo após um ajuste no relógio.
 */
export type CutoffKind = "complete" | "incomplete" | "saved" | "stale" | "assumed" | "future" | "mixed" | "ahead";
export type Cutoff = { readonly kind: CutoffKind; readonly days: number | null };

export function recordCutoff(record: MonthlyRecord, today: CalendarDay): Cutoff {
  if (record.partCutoffs) {
    // Canal sem data no mês em andamento vale até ontem: igual a um canal salvo até ontem.
    const parts = record.partCutoffs.map(day => singleCutoff({ ...record, throughDay: day ?? undefined }, today));
    if (parts.some(part => part.kind === "ahead")) return { kind: "ahead", days: null };
    if (parts.some(part => part.days !== parts[0]!.days)) return { kind: "mixed", days: null };
    const kind =
      parts.find(part => part.kind === "stale")?.kind ??
      parts.find(part => part.kind === "assumed")?.kind ??
      parts[0]!.kind;
    return { kind, days: parts[0]!.days };
  }
  return singleCutoff(record, today);
}

function singleCutoff(record: MonthlyRecord, today: CalendarDay): Cutoff {
  const order = comparePeriods(record, today);
  if (order > 0) return { kind: "future", days: 0 };
  const total = daysInMonth(record);
  if (order < 0) {
    const days = record.throughDay ?? total;
    return { kind: days < total ? "incomplete" : "complete", days };
  }
  const yesterday = today.day - 1;
  if (record.throughDay === undefined) return { kind: "assumed", days: yesterday };
  const days = record.throughDay;
  if (days > yesterday) return { kind: "ahead", days: null };
  return { kind: days < yesterday ? "stale" : "saved", days };
}

/**
 * Data de corte gravada ao salvar. Mês em andamento: o dia escolhido (padrão: ontem). Mês
 * encerrado: só um dia escolhido antes do último fica gravado; o padrão é o mês inteiro.
 */
export function cutoffForSave(
  period: Period,
  today: CalendarDay,
  chosen: number | null,
  saved: MonthlyRecord | null = null,
): number | undefined {
  // Editar valores não muda o intervalo dos totais. Só uma escolha explícita altera o corte.
  if (chosen === null && saved?.throughDay !== undefined && samePeriod(period, saved)) return saved.throughDay;
  const order = comparePeriods(period, today);
  const valid = (max: number) => chosen !== null && Number.isInteger(chosen) && chosen >= 1 && chosen <= max;
  if (order < 0) return valid(daysInMonth(period) - 1) ? chosen! : undefined;
  if (order > 0) return undefined;
  const yesterday = today.day - 1;
  if (yesterday < 1) return undefined;
  return valid(yesterday) ? chosen! : yesterday;
}

/**
 * Os totais mudaram e a data ficou a antiga: antes de gravar, a tela pergunta até que dia eles
 * valem. Sem a pergunta, a média e a projeção dividem os totais novos pelos dias antigos.
 */
export function cutoffQuestion(
  period: Period,
  today: CalendarDay,
  chosen: number | null,
  saved: MonthlyRecord | null,
  next: MonthlyRecord,
): { saved: number; latest: number; fullMonth: boolean } | null {
  if (
    chosen !== null ||
    saved?.throughDay === undefined ||
    sameRecordValues({ ...next, throughDay: saved.throughDay }, saved)
  )
    return null;
  const choices = cutoffChoices(period, today, saved);
  if (!choices || saved.throughDay >= choices.max) return null;
  return { saved: saved.throughDay, latest: choices.max, fullMonth: choices.fullMonth };
}

/** Opções do seletor "Totais acumulados até": mês em andamento, ou encerrado salvo incompleto. */
export function cutoffChoices(
  period: { year: number; month: number },
  today: CalendarDay,
  saved: MonthlyRecord | null,
): { max: number; fullMonth: boolean } | null {
  const order = comparePeriods(period, today);
  if (order === 0) return today.day > 1 ? { max: today.day - 1, fullMonth: false } : null;
  if (order < 0 && saved?.throughDay !== undefined) return { max: daysInMonth(period), fullMonth: true };
  return null;
}
