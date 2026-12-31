import { countedDays, formatDayMonth, periodStatus, type CalendarDay, type Period } from "../domain/period";

/**
 * No mês em andamento, média e comparação ≈ contam até ontem; a dica pede os totais no mesmo
 * intervalo. No dia 1º ainda não há dia encerrado (o painel já explica), então não aparece.
 */
export function inProgressHint(selected: Period, today: CalendarDay): string | null {
  if (periodStatus(selected, today) !== "current") return null;
  const days = countedDays(selected, today);
  if (days === 0) return null;
  return `Mês em andamento: informe os acumulados do dia 1 até a data de corte (padrão: ontem, ${formatDayMonth({ day: days, month: selected.month })}).`;
}
