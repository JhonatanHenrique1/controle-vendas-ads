import { dailyMoney, shiftDay, weekLabel, type WeeklySummary } from "../domain/weekly";
import { count } from "../ui/texts";
import { WEEK_METRICS } from "../ui/weekMetrics";
import { AnimatedValue } from "./AnimatedValue";
import { MetricTrend } from "./MetricTrend";

export function WeekSummaryPanel({
  summary,
  start,
  scopeName,
}: {
  summary: WeeklySummary;
  start: string;
  scopeName: string;
}) {
  const dailyRevenue = dailyMoney(summary.total, "revenue"),
    dailyAds = dailyMoney(summary.total, "ads");
  return (
    <section className="panel weekly-summary" aria-labelledby="resumo-semana-titulo">
      <div className="weekly-section-heading">
        <h2 id="resumo-semana-titulo" className="panel-title">
          Resumo da semana · {scopeName}
        </h2>
        <span className="badge">{summary.total.days}/7 dias informados</span>
      </div>
      <dl className="weekly-metrics">
        {WEEK_METRICS.map(({ id, label }) => {
          const variation = summary.comparison.changes[id];
          return (
            <div className="weekly-metric" key={id}>
              <dt>{label}</dt>
              <dd className={id === "pairs" || id === "avgPerDay" ? "metric__value--mint" : "metric__value--lavender"}>
                <AnimatedValue id={id} value={summary.total.metrics?.[id] ?? null} />
              </dd>
              <dd>
                {variation.available ? (
                  <MetricTrend
                    id={id}
                    change={variation}
                    changes={summary.comparison.changes}
                    comparison="nos dias comparáveis da semana anterior"
                  />
                ) : (
                  <span className="form-hint">Sem comparação</span>
                )}
              </dd>
              {(id === "revenue" || id === "ads") && (
                <dd className="weekly-daily">
                  Média/dia{" "}
                  <strong>
                    <AnimatedValue id={id} value={id === "revenue" ? dailyRevenue : dailyAds} />
                  </strong>
                </dd>
              )}
            </div>
          );
        })}
      </dl>
      <p className="form-hint">
        {summary.rows.length} de {summary.expectedCells} registros possíveis de marketplace/dia.
        {` Comparação com ${weekLabel(shiftDay(start, -7))}: ${count(summary.comparison.cells, "registro", "registros")} em comum (${count(summary.comparison.days, "dia", "dias")}).`}
        {
          " As médias usam os dias informados. Retorno s/ Ads inclui todas as vendas; Ads por par inclui somente anúncios."
        }
      </p>
    </section>
  );
}
