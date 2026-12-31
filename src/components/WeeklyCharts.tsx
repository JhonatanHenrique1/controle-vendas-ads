import { useState, type CSSProperties } from "react";
import { MetricTrend } from "./MetricTrend";
import { EMPTY_VALUE, formatAverage, formatMetric } from "../domain/format";
import type { MetricId } from "../domain/metrics";
import { ratio } from "../domain/ratio";
import { formatWeekDay, type WeeklySummary } from "../domain/weekly";
import { count } from "../ui/texts";
import { barMagnitude, WEEK_METRICS } from "../ui/weekMetrics";
import { WeekDaysChart } from "./WeekDaysChart";

function MarketBars({ summary, metric }: { summary: WeeklySummary; metric: MetricId }) {
  const maxMarket = Math.max(0, ...summary.byMarket.map(m => barMagnitude(m.total, metric))) || 1;
  return (
    <div className="weekly-market-bars">
      {summary.byMarket.map(m => {
        const change = m.comparison.changes[metric];
        const value = m.total.metrics ? formatMetric(metric, m.total.metrics[metric]) : EMPTY_VALUE;
        const share =
          summary.total.revenue > 0n
            ? `${formatAverage(ratio(m.total.revenue * 100n, summary.total.revenue))}% do faturamento`
            : "Sem participação calculável";
        return (
          <div className="weekly-market-bar" key={m.id}>
            <div className="weekly-market-bar__text">
              <strong>{m.name}</strong>
              <span>{value}</span>
              <MetricTrend id={metric} change={change} changes={m.comparison.changes} comparison="vs semana anterior" />
            </div>
            <div className="weekly-market-track" aria-hidden="true">
              <span style={{ "--bar-scale": barMagnitude(m.total, metric) / maxMarket } as CSSProperties} />
            </div>
            <p className="form-hint">
              {m.total.days} de 7 dias informados · {share}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function WeeklyCharts({ summary }: { summary: WeeklySummary }) {
  const [metric, setMetric] = useState<MetricId>("revenue");
  const [selected, setSelected] = useState(0);
  const selectedDay = summary.daily[selected]!;
  const label = WEEK_METRICS.find(m => m.id === metric)!.label;
  return (
    <section className="panel weekly-charts" aria-labelledby="semana-graficos-titulo">
      <div className="weekly-section-heading">
        <h2 id="semana-graficos-titulo" className="panel-title">
          Evolução e marketplaces
        </h2>
        <span className="form-hint">Valores salvos</span>
      </div>
      <div className="year-controls" role="group" aria-label="Indicador do gráfico semanal">
        {WEEK_METRICS.map(m => (
          <button
            type="button"
            key={m.id}
            className={`market-filter${metric === m.id ? " is-active" : ""}`}
            aria-pressed={metric === m.id}
            onClick={() => setMetric(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <WeekDaysChart daily={summary.daily} metric={metric} label={label} selected={selected} onSelect={setSelected} />
      <div className="year-chart-detail">
        <strong>
          {formatWeekDay(selectedDay.date)} ·{" "}
          {selectedDay.total.metrics ? formatMetric(metric, selectedDay.total.metrics[metric]) : "Sem lançamento"}
        </strong>
        <span>{count(selectedDay.total.count, "marketplace informado", "marketplaces informados")}</span>
        <MetricTrend
          id={metric}
          change={selectedDay.comparison.changes[metric]}
          changes={selectedDay.comparison.changes}
          comparison={`em ${count(selectedDay.comparison.cells, "marketplace comparável", "marketplaces comparáveis")} da semana anterior`}
        />
      </div>
      <p className="form-hint">
        Os percentuais usam os mesmos marketplaces e dias da semana com dados nas duas semanas. — indica ausência de
        base válida. Os valores das barras são os totais informados no filtro.
      </p>
      <h3 className="weekly-subtitle">{label} por marketplace</h3>
      <MarketBars summary={summary} metric={metric} />
    </section>
  );
}
