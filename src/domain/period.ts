/** Competência mensal. `month` vai de 1 (janeiro) a 12 (dezembro). */
export type Period = { readonly year: number; readonly month: number };

// Faixa plausível de competências; também limita o tamanho do seletor de mês.
export const MIN_YEAR = 1900;
export const MAX_YEAR = 2200;

const MONTH_NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

const MONTH_ABBREVIATIONS = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
] as const;

const DAYS_PER_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function isValidPeriod(value: { year: unknown; month: unknown }): value is Period {
  const { year, month } = value;
  return (
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    (year as number) >= MIN_YEAR &&
    (year as number) <= MAX_YEAR &&
    (month as number) >= 1 &&
    (month as number) <= 12
  );
}

/** Identificador único da competência: `YYYY-MM`. */
export function periodKey({ year, month }: Period): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function parsePeriodKey(key: string): Period | null {
  const match = /^(\d{4})-(\d{2})$/.exec(key);
  if (!match) return null;
  const period = { year: Number(match[1]), month: Number(match[2]) };
  return isValidPeriod(period) ? period : null;
}

export function samePeriod(a: Period, b: Period): boolean {
  return a.year === b.year && a.month === b.month;
}

/** Negativo se `a` vem antes de `b`, zero se iguais, positivo se depois. */
export function comparePeriods(a: Period, b: Period): number {
  return a.year !== b.year ? a.year - b.year : a.month - b.month;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth({ year, month }: Period): number {
  if (month === 2 && isLeapYear(year)) return 29;
  const days = DAYS_PER_MONTH[month - 1];
  if (days === undefined) throw new RangeError(`Mês inválido: ${month}`);
  return days;
}

/** Mês de calendário imediatamente anterior, inclusive na virada de ano. */
export function previousPeriod({ year, month }: Period): Period {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

/** Dia do calendário local (a data de hoje no computador). */
export type CalendarDay = { readonly year: number; readonly month: number; readonly day: number };

export function calendarDayFromDate(date: Date): CalendarDay {
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

export function sameCalendarDay(a: CalendarDay, b: CalendarDay): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/**
 * Dias que entram na média de pares por dia:
 * mês encerrado → todos os dias do mês; mês em andamento → do dia 1 até ontem
 * (hoje ainda não terminou); mês futuro → nenhum.
 */
export function countedDays(period: Period, today: CalendarDay): number {
  const order = comparePeriods(period, today);
  if (order < 0) return daysInMonth(period);
  if (order > 0) return 0;
  return today.day - 1;
}

/** "26/10". */
export function formatDayMonth({ day, month }: { day: number; month: number }): string {
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`;
}

export type PeriodStatus = "past" | "current" | "future";

export function periodStatus(period: Period, today: Period): PeriodStatus {
  const order = comparePeriods(period, today);
  if (order < 0) return "past";
  return order === 0 ? "current" : "future";
}

function monthName(month: number): string {
  return MONTH_NAMES[month - 1] ?? "";
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function monthLabel(month: number): string {
  return capitalize(monthName(month));
}

/** "Outubro 2026" — cabeçalho do painel. */
export function formatPeriodTitle(period: Period): string {
  return `${monthLabel(period.month)} ${period.year}`;
}

/** "Outubro / 2026" — seletor do formulário. */
export function formatPeriodOption(period: Period): string {
  return `${monthLabel(period.month)} / ${period.year}`;
}

/** "outubro de 2026" — uso dentro de frases. */
export function formatPeriodSentence(period: Period): string {
  return `${monthName(period.month)} de ${period.year}`;
}

/** "Out/2026" — histórico. */
export function formatPeriodShort(period: Period): string {
  return `${MONTH_ABBREVIATIONS[period.month - 1] ?? ""}/${period.year}`;
}
