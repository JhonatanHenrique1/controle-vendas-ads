import { GENERAL, type Workspace } from "../domain/marketplace";
import { buildPerformanceReport, missingMarkets, oneSidedSummary } from "../domain/performanceReport";
import { samePeriod, type CalendarDay, type Period } from "../domain/period";

export function reviewMonthlyPdfs(base: Workspace, period: Period, today: CalendarDay) {
  const activeClients = new Set(base.records.filter(row => samePeriod(row, period)).map(row => row.clientId));
  return base.clients.map(client => {
    if (!activeClients.has(client.id)) return { client, status: "empty" as const, detail: "Sem lançamento" };
    const report = buildPerformanceReport(base, client.id, GENERAL, { kind: "month", period }, today);
    const month = report.months.find(row => samePeriod(row.period, period));
    const missing = missingMarkets(base, client.id, period);
    const warning = missing.length ? ` · Falta lançar ${oneSidedSummary(missing).names}` : "";
    return {
      client,
      status: month?.partial || missing.length ? ("partial" as const) : ("complete" as const),
      detail: (month?.status ?? "Mês completo") + warning,
    };
  });
}
