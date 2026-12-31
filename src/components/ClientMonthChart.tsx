import type { CSSProperties } from "react";
import { PROPORTIONAL_METRICS, type MetricId } from "../domain/metrics";
import { formatPeriodTitle } from "../domain/period";
import type { PodiumPlace } from "../domain/podium";
import { formatWeekDay } from "../domain/weekly";
import { magnitude, type ChartPanel } from "../ui/clientComparison";
import { indicatorLabel } from "../ui/indicators";
import { count } from "../ui/texts";
import { totalsChangeMath } from "../ui/realMath";
import { AnimatedValue } from "./AnimatedValue";
import { MedalIcon, TrophyIcon } from "./Icons";
import { MetricTrend } from "./MetricTrend";

/** Barras de um mês, uma por cliente. `limit` é o topo da escala comum a todos os meses. */
export function ClientMonthChart({
  panel,
  indicator,
  limit,
}: {
  panel: ChartPanel;
  indicator: MetricId;
  limit: number;
}) {
  const { range } = panel;
  return (
    <figure className="comparison-figure" data-comparison-month={panel.key}>
      <figcaption>
        <strong>{formatPeriodTitle(panel.period)}</strong>
        {range.kind === "days" && (
          <small>
            {formatWeekDay(range.start)} a {formatWeekDay(range.end)}
          </small>
        )}
      </figcaption>
      <div
        className="comparison-scroll"
        role="region"
        aria-label={`Indicadores de ${formatPeriodTitle(panel.period)}`}
        tabIndex={0}
      >
        <ul className="comparison-columns">
          {panel.entries.map(({ client, current, previous, trend }) => {
            const value = current?.metrics[indicator];
            return (
              <li key={client.id} className="comparison-column">
                <div className="comparison-rank-slot">
                  <PodiumBadge rank={panel.podium.get(client.id)} indicator={indicator} clientName={client.name} />
                </div>
                <div className="comparison-bar-track" aria-hidden="true">
                  <span
                    className="comparison-bar"
                    style={{ "--comparison-bar": magnitude(value) / limit } as CSSProperties}
                  />
                </div>
                <strong>{client.name}</strong>
                <span className="comparison-value">
                  {current ? <AnimatedValue id={indicator} value={value ?? null} /> : "Sem lançamento"}
                </span>
                {current && !current.full && (
                  <small>
                    {current.days ? `Parcial · ${count(current.days, "dia", "dias")}` : "Datas de corte distintas"}
                  </small>
                )}
                {range.kind === "months" && (
                  <MetricTrend
                    id={indicator}
                    change={trend?.changes[indicator]}
                    changes={trend?.changes}
                    comparison="vs mês anterior"
                    estimate={!!trend?.estimate && PROPORTIONAL_METRICS.includes(indicator)}
                    math={totalsChangeMath(indicator, current, previous, trend)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </figure>
  );
}

function PodiumBadge({
  rank,
  indicator,
  clientName,
}: {
  rank: PodiumPlace | undefined;
  indicator: MetricId;
  clientName: string;
}) {
  if (!rank) return null;
  const label = `${rank.place}º lugar${rank.tied ? " (empate)" : ""} em ${indicatorLabel(indicator)}: ${clientName}`;
  // A chave recria o selo quando a colocação muda.
  return (
    <span
      key={rank.place}
      className={`comparison-rank comparison-rank--${rank.place}`}
      role="img"
      aria-label={label}
      title={label}
    >
      {rank.place === 1 ? <TrophyIcon /> : <MedalIcon />}
      <span aria-hidden="true">
        {rank.place}º{rank.tied && <small> empate</small>}
      </span>
    </span>
  );
}
