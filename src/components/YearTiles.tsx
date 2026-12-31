import { useMemo } from "react";
import { summarizeDailyMoney } from "../domain/aggregate";
import { compareMetrics } from "../domain/metrics";
import { ticketFromMetrics, TICKET_HELP } from "../domain/ticket";
import type { buildYearSummary } from "../domain/year";
import { indicatorLabel } from "../ui/indicators";
import { count } from "../ui/texts";
import { YEAR_METRIC_IDS } from "../ui/yearMonths";
import { AnimatedValue } from "./AnimatedValue";
import { MetricTrend } from "./MetricTrend";

/** Totais do ano, variação contra o ano anterior e a explicação do que entra na conta. */
export function YearTiles({ annual, year }: { annual: ReturnType<typeof buildYearSummary>; year: number }) {
  const { total, currentComparable: now, previousComparable: before, comparableCount } = annual;
  const annualDaily = useMemo(() => summarizeDailyMoney(total), [total]);
  const annualChanges = useMemo(() => compareMetrics(now.metrics, before.metrics), [now, before]);
  const tiles = useMemo(
    () =>
      YEAR_METRIC_IDS.map(id => {
        const v = total.metrics?.[id];
        return {
          id,
          label: indicatorLabel(id),
          metricValue: v ?? null,
          change: v?.defined ? annualChanges?.[id] : null,
        };
      }),
    [total, annualChanges],
  );
  return (
    <>
      <dl className="year-tiles">
        {tiles.map(({ id, label, metricValue, change }) => (
          <div key={id}>
            <dt>{label} no ano</dt>
            <dd className={id === "pairs" || id === "avgPerDay" ? "year-mint" : "year-lavender"}>
              <AnimatedValue id={id} value={metricValue} />
              {(id === "revenue" || id === "ads") && (
                <small className="year-daily" data-year-daily={id}>
                  Média/dia{" "}
                  <strong>
                    <AnimatedValue id={id} value={annualDaily?.[id] ?? null} />
                  </strong>
                </small>
              )}
              {id === "revenue" && (
                <small className="year-daily" data-year-ticket>
                  Ticket médio por par{" "}
                  <strong>
                    <AnimatedValue id="revenue" value={ticketFromMetrics(total.metrics)} />
                  </strong>
                </small>
              )}
              <small>
                <MetricTrend id={id} change={change} changes={annualChanges} comparison={`vs ${year - 1}`} />
              </small>
            </dd>
          </div>
        ))}
      </dl>
      <p className="form-hint year-comparison-note">
        {total.count === 1 ? "Totais de 1 mês lançado" : `Totais de ${total.count} meses lançados`}, incluindo parciais.
        As médias diárias dividem os totais pelos dias informados {total.count === 1 ? "nesse mês" : "nesses meses"}
        {total.hasUncountedMonths
          ? ". Ficam indisponíveis quando há datas de corte incompatíveis ou meses sem dias encerrados"
          : ` (${count(total.days, "dia", "dias")})`}
        . A variação anual considera apenas meses completos em comum nos dois anos ({comparableCount}).
      </p>
      <p className="form-hint">
        {TICKET_HELP} Em PDF do ano você escolhe o que entra no arquivo, que utiliza apenas dados salvos.
      </p>
    </>
  );
}
