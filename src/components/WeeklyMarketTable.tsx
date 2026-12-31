import { formatMetric } from "../domain/format";
import type { WeeklySummary } from "../domain/weekly";
import { indicators } from "../ui/indicators";
import { count } from "../ui/texts";
import { MetricTrend } from "./MetricTrend";

const TABLE_METRICS = indicators("pairs", "revenue", "ads", "roas", "adsPerPair");

type Props = { byMarket: WeeklySummary["byMarket"]; scope: string; onScope: (scope: string) => void };

export function WeeklyMarketTable({ byMarket, scope, onScope }: Props) {
  return (
    <section className="panel" aria-labelledby="detalhes-semana-titulo">
      <h2 id="detalhes-semana-titulo" className="panel-title">
        Detalhamento por marketplace
      </h2>
      <div
        className="weekly-table-wrap"
        role="region"
        aria-label="Tabela de desempenho semanal por marketplace"
        tabIndex={0}
      >
        <table className="year-table">
          <thead>
            <tr>
              {["Marketplace", "Dias", ...TABLE_METRICS.map(item => item.label), "Faturamento vs anterior"].map(
                label => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {byMarket.map(market => {
              const variation = market.comparison.changes.revenue;
              return (
                <tr key={market.id}>
                  <th scope="row">
                    {scope === market.id ? (
                      market.name
                    ) : (
                      <button type="button" className="btn-link" onClick={() => onScope(market.id)}>
                        {market.name}
                      </button>
                    )}
                  </th>
                  <td>{market.total.days}/7</td>
                  {TABLE_METRICS.map(({ id }) => (
                    <td key={id}>{market.total.metrics ? formatMetric(id, market.total.metrics[id]) : "—"}</td>
                  ))}
                  <td>
                    <MetricTrend id="revenue" change={variation} comparison="vs semana anterior" />
                    <small>{count(market.comparison.days, "dia comparável", "dias comparáveis")}</small>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
