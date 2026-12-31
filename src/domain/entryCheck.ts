import { recordCutoff } from "./cutoff";
import { formatMoney, formatMoneyRatio, formatPairs, formatShare } from "./format";
import { comparePeriods, daysInMonth, formatDayMonth, type CalendarDay } from "./period";
import { ratio, type Ratio } from "./ratio";
import type { MonthlyRecord } from "./record";

/** Menos pares que isso fazem o valor por par variar demais para servir de comparação. */
const MIN_PAIRS = 5;
const MONTHS = 6;
/** Pergunta quando o valor por par passa de 1,5 vez o costume, ou fica abaixo de 1/1,5. */
const FAR = ratio(3, 2);
const HIGH_ADS = ratio(20, 100);

const above = (a: Ratio, b: Ratio) => a.num * b.den > b.num * a.den;
const times = (a: Ratio, b: Ratio) => ratio(a.num * b.num, a.den * b.den);

/** Valor por par do meio entre os últimos meses anteriores ao lançado; `null` sem histórico. */
function usualTicket(next: MonthlyRecord, history: readonly MonthlyRecord[]): Ratio | null {
  const tickets = history
    .filter(r => comparePeriods(r, next) < 0 && r.pairsSold >= MIN_PAIRS && r.revenueCents > 0)
    .sort((a, b) => comparePeriods(b, a))
    .slice(0, MONTHS)
    .map(r => ratio(r.revenueCents, r.pairsSold))
    .sort((a, b) => (above(a, b) ? 1 : above(b, a) ? -1 : 0));
  return tickets[Math.floor(tickets.length / 2)] ?? null;
}

function shrunk(next: MonthlyRecord, saved: MonthlyRecord): string | null {
  const parts = [
    next.pairsSold < saved.pairsSold && `pares de ${formatPairs(saved.pairsSold)} para ${formatPairs(next.pairsSold)}`,
    next.revenueCents < saved.revenueCents &&
      `faturamento de ${formatMoney(saved.revenueCents)} para ${formatMoney(next.revenueCents)}`,
    next.adsSpendCents < saved.adsSpendCents &&
      `Ads de ${formatMoney(saved.adsSpendCents)} para ${formatMoney(next.adsSpendCents)}`,
  ].filter(part => part !== false);
  return parts.length === 0 ? null : `O acumulado diminuiu: ${new Intl.ListFormat("pt-BR").format(parts)}.`;
}

/**
 * O que parece erro de digitação em um lançamento, em frases para a pergunta antes de salvar.
 * Nunca impede de salvar. `history` traz os lançamentos do mesmo marketplace.
 */
export function checkEntry(
  next: MonthlyRecord,
  saved: MonthlyRecord | null,
  history: readonly MonthlyRecord[],
  today: CalendarDay,
): string[] {
  const same = (field: "pairsSold" | "revenueCents" | "adsSpendCents") => saved?.[field] === next[field];
  if (same("pairsSold") && same("revenueCents") && same("adsSpendCents")) return [];

  const warnings: string[] = [];
  const { pairsSold, revenueCents, adsSpendCents } = next;
  if (pairsSold > 0 && revenueCents === 0)
    warnings.push(
      `Há ${formatPairs(pairsSold)} ${pairsSold === 1 ? "par vendido" : "pares vendidos"} e nenhum faturamento.`,
    );
  if (pairsSold === 0 && revenueCents > 0) warnings.push("Há faturamento e nenhum par vendido.");

  const usual = usualTicket(next, history);
  if (usual && pairsSold >= MIN_PAIRS && revenueCents > 0) {
    const ticket = ratio(revenueCents, pairsSold);
    if (above(ticket, times(usual, FAR)) || above(usual, times(ticket, FAR)))
      warnings.push(`O faturamento dá ${formatMoneyRatio(ticket)} por par. O costume é ${formatMoneyRatio(usual)}.`);
  }
  if (revenueCents > 0) {
    const share = ratio(adsSpendCents, revenueCents);
    if (above(share, HIGH_ADS)) warnings.push(`O gasto em Ads é ${formatShare(share)} do faturamento.`);
  }

  if (saved) {
    const days = (record: MonthlyRecord) => recordCutoff(record, today).days ?? daysInMonth(record);
    if (days(next) >= days(saved)) {
      const less = shrunk(next, saved);
      if (less) warnings.push(less);
    }
    if (days(next) > days(saved) && adsSpendCents > 0 && same("adsSpendCents") && revenueCents > saved.revenueCents)
      warnings.push(
        `O gasto em Ads continua ${formatMoney(adsSpendCents)}, igual ao de ${formatDayMonth({ day: days(saved), month: saved.month })}.`,
      );
  }
  return warnings;
}
