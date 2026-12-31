import type { CSSProperties } from "react";
import { EMPTY_VALUE, formatMetric, formatVariation } from "../domain/format";
import { variationTone, type MetricId, type Variation } from "../domain/metrics";
import { formatWeekDay, weekdayLabel, type WeeklySummary } from "../domain/weekly";
import { barMagnitude, WEEK_METRICS } from "../ui/weekMetrics";

const changeText = (change: Variation) => (change.available ? formatVariation(change.tenthsOfPercent) : EMPTY_VALUE);

type Props = {
  daily: WeeklySummary["daily"];
  metric: MetricId;
  label: string;
  selected: number;
  onSelect: (index: number) => void;
};

/** Barras dos sete dias. O dia em foco aparece detalhado abaixo do gráfico. */
export function WeekDaysChart({ daily, metric, label, selected, onSelect }: Props) {
  const maximum = Math.max(0, ...daily.map(d => barMagnitude(d.total, metric))) || 1;
  const column = Math.max(
    92,
    ...daily.flatMap(d => WEEK_METRICS.map(m => changeText(d.comparison.changes[m.id]).length * 8 + 20)),
  );
  return (
    <div
      className="year-chart-wrap"
      role="region"
      aria-label="Gráfico diário da semana com rolagem horizontal"
      tabIndex={0}
    >
      <svg
        className="year-chart week-chart"
        viewBox={`0 0 ${column * 7 + 40} 320`}
        style={{ minWidth: column * 7 + 40 }}
        aria-label={`${label} por dia da semana`}
      >
        <line x1="20" x2={column * 7 + 20} y1="230" y2="230" stroke="var(--color-divider)" />
        {daily.map((day, index) => {
          const center = 20 + column * (index + 0.5),
            scale = barMagnitude(day.total, metric) / maximum;
          const change = day.comparison.changes[metric],
            tone = change.available ? variationTone(metric, change.tenthsOfPercent, day.comparison.changes) : "neutral";
          const shown = day.total.metrics ? formatMetric(metric, day.total.metrics[metric]) : "Sem lançamento";
          return (
            <g
              key={index}
              className="year-chart-month"
              tabIndex={0}
              role="button"
              aria-pressed={selected === index}
              aria-label={`${weekdayLabel(day.date)} ${formatWeekDay(day.date)}, ${shown}, ${changeText(change)} em dias comparáveis da semana anterior`}
              onFocus={() => onSelect(index)}
              onMouseEnter={() => onSelect(index)}
              onClick={() => onSelect(index)}
              onKeyDown={e => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(index);
                }
              }}
            >
              <title>{`${formatWeekDay(day.date)}: ${shown}`}</title>
              <rect
                className="year-chart-hit"
                x={20 + column * index + 4}
                y="20"
                width={column - 8}
                height="284"
                rx="6"
              />
              <rect
                className="bar"
                x={center - 22}
                y="30"
                width="44"
                height="200"
                rx="4"
                style={{ "--bar-scale": scale, opacity: scale > 0 ? 1 : 0 } as CSSProperties}
              />
              {scale === 0 && (
                <text x={center} y="220" textAnchor="middle">
                  {day.total.metrics?.[metric].defined ? "0" : EMPTY_VALUE}
                </text>
              )}
              <text x={center} y="250" textAnchor="middle">
                {weekdayLabel(day.date)} {day.date.slice(8)}
              </text>
              <text
                x={center}
                y="280"
                textAnchor="middle"
                className={`year-chart-percent ${tone === "favorable" ? "up" : tone === "unfavorable" ? "down" : "neutral"}`}
              >
                {changeText(change)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
