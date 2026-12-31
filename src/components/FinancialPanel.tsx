import { memo, useMemo } from "react";
import {
  GENERAL,
  limitKey,
  marketplaceName,
  scopedRecords,
  type AdsLimit,
  type Workspace,
} from "../domain/marketplace";
import { buildMonthView } from "../domain/metrics";
import {
  formatDayMonth,
  periodStatus,
  previousPeriod,
  samePeriod,
  type CalendarDay,
  type Period,
} from "../domain/period";
import { buildMonthProjection } from "../domain/projection";
import { BudgetPlanner } from "./BudgetPlanner";
import { MetricsPanel } from "./MetricsPanel";

type Props = {
  base: Workspace;
  clientId: string;
  marketId: string;
  period: Period;
  today: CalendarDay;
  /** Muda ao trocar de mês ou descartar: reinicia o que foi digitado no teto. */
  budgetEpoch: number;
  onLimit: (limit: AdsLimit | null) => boolean;
  onLimitDirty: (dirty: boolean) => void;
  onBackToHistory?: (() => void) | undefined;
  onFill: () => void;
  onOpenGeneral: () => void;
};

/** Indicadores do mês aberto. Separado e memorizado: digitar no formulário não refaz as contas. */
export const FinancialPanel = memo(function FinancialPanel({
  base,
  clientId,
  marketId,
  period,
  today,
  budgetEpoch,
  onLimit,
  onLimitDirty,
  onBackToHistory,
  onFill,
  onOpenGeneral,
}: Props) {
  const records = useMemo(() => scopedRecords(base, clientId, marketId), [base.records, clientId, marketId]);
  const view = useMemo(() => buildMonthView(records, period, today), [records, period, today]);
  const projection = useMemo(() => buildMonthProjection(records, period, today), [records, period, today]);
  const cutoffDetail = useMemo(() => {
    if (marketId !== GENERAL) return null;
    const rows = base.records.filter(record => record.clientId === clientId && samePeriod(record, period));
    if (rows.length < 2) return null;
    return rows
      .map(record => {
        const name = marketplaceName(base.marketplaces.find(market => market.id === record.marketplaceId));
        return `${name} ${record.throughDay ? `até ${formatDayMonth({ day: record.throughDay, month: record.month })}` : "sem data"}`;
      })
      .join(" · ");
  }, [base.records, base.marketplaces, clientId, marketId, period]);
  const status = periodStatus(period, today);
  return (
    <MetricsPanel
      view={view}
      projection={projection}
      cutoffDetail={cutoffDetail}
      today={today}
      status={status}
      previousStatus={periodStatus(previousPeriod(period), today)}
      onBackToHistory={onBackToHistory}
      onFill={onFill}
      budgetSlot={
        status !== "future" ? (
          <BudgetPlanner
            resetKey={`${limitKey(clientId, period, marketId)}/${budgetEpoch}`}
            base={base}
            clientId={clientId}
            marketId={marketId}
            period={period}
            today={today}
            onLimit={onLimit}
            onOpenGeneral={onOpenGeneral}
            onDraftChange={onLimitDirty}
          />
        ) : null
      }
    />
  );
});
