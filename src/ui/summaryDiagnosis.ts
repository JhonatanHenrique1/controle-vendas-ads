import { decompose, monthSide } from "../domain/decomposition";
import { GENERAL, scopedRecords, type Workspace } from "../domain/marketplace";
import { previousPeriod, type CalendarDay, type Period } from "../domain/period";
import { diagnose } from "./diagnosis";

/** A linha de diagnóstico do mês contra o mês anterior, a mesma do comparador de Vendas e Ads. */
export function summaryDiagnosis(base: Workspace, clientId: string, period: Period, today: CalendarDay): string | null {
  const records = scopedRecords(base, clientId, GENERAL);
  const current = monthSide(records, period, today),
    before = monthSide(records, previousPeriod(period), today);
  const result = current && before ? decompose(current, before) : null;
  return result ? diagnose(result) : null;
}
