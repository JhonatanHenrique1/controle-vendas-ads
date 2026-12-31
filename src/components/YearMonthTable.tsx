import type { MetricId, MonthView } from "../domain/metrics";
import { monthLabel } from "../domain/period";
import { indicatorLabel } from "../ui/indicators";
import { isEstimate, monthStatus, ticketText, YEAR_METRIC_IDS, YEAR_METRICS, type YearMonth } from "../ui/yearMonths";
import { changeMath } from "../ui/realMath";
import { MetricTrend } from "./MetricTrend";

type Props = {
  months: readonly YearMonth[];
  /** Os mesmos 12 meses, comparados com o mesmo mês do ano anterior. */
  yearAgo: readonly MonthView[];
  metric: MetricId;
  year: number;
};

/** Tabela mês a mês, com as duas comparações do indicador escolhido. */
export function YearMonthTable({ months, yearAgo, metric, year }: Props) {
  const metricLabel = indicatorLabel(metric);
  return (
    <div className="year-table-wrap" role="region" aria-label="Tabela mês a mês" tabIndex={0}>
      <table className="year-table wrap-head">
        <caption>Mês a mês</caption>
        <thead>
          <tr>
            <th scope="col">Mês</th>
            {YEAR_METRICS.map(m => (
              <th scope="col" key={m.id}>
                {m.label}
              </th>
            ))}
            <th scope="col">{metricLabel} vs mês anterior</th>
            <th scope="col">
              {metricLabel} vs mesmo mês de {year - 1}
            </th>
          </tr>
        </thead>
        <tbody>
          {months.map(m => {
            const ago = yearAgo[m.period.month - 1]!;
            return (
              <tr key={m.period.month}>
                <th scope="row">
                  {monthLabel(m.period.month)}
                  <small>{monthStatus(m)}</small>
                </th>
                {YEAR_METRIC_IDS.map(id => (
                  <td key={id}>
                    {m.formatted[id]}
                    {(id === "revenue" || id === "ads") && (
                      <small className="year-table-daily" data-month-daily={id}>
                        Média/dia {m.daily[id]}
                      </small>
                    )}
                    {id === "revenue" && (
                      <small className="year-table-daily">Ticket/par {ticketText(m.view.metrics)}</small>
                    )}
                  </td>
                ))}
                <td>
                  <MetricTrend
                    id={metric}
                    change={m.view.variations?.[metric]}
                    changes={m.view.variations}
                    comparison="vs mês anterior"
                    estimate={isEstimate(m.view, metric)}
                    math={changeMath(m.view, metric)}
                  />
                </td>
                <td>
                  <MetricTrend
                    id={metric}
                    change={ago.variations?.[metric]}
                    changes={ago.variations}
                    comparison={`vs ${year - 1}`}
                    estimate={isEstimate(ago, metric)}
                    math={changeMath(ago, metric)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
