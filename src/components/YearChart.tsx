import { useState, type CSSProperties } from "react";
import { EMPTY_VALUE } from "../domain/format";
import { variationTone, type MetricId, type Tone, type Variation } from "../domain/metrics";
import { monthLabel } from "../domain/period";
import { indicatorLabel } from "../ui/indicators";
import { isEstimate, monthStatus, YEAR_METRIC_IDS, type YearMonth } from "../ui/yearMonths";
import { changeMath } from "../ui/realMath";
import { MetricTrend } from "./MetricTrend";

const MIN_COLUMN_WIDTH = 77.5;

function barValue(m: YearMonth, metric: MetricId): number {
  const v = m.view.metrics?.[metric];
  return v?.defined ? Number(v.value.num) / Number(v.value.den) : 0;
}

function toneClass(tone: Tone): string {
  if (tone === "favorable") return "up";
  if (tone === "unfavorable") return "down";
  return "neutral";
}

function changeArrow(tenthsOfPercent: bigint): string {
  if (tenthsOfPercent > 0n) return "▲";
  if (tenthsOfPercent < 0n) return "▼";
  return "=";
}

/** Gráfico mês a mês do indicador escolhido, com a linha de detalhe do mês apontado. */
export function YearChart({
  months,
  metric,
  year,
  initialMonth,
}: {
  months: readonly YearMonth[];
  metric: MetricId;
  year: number;
  initialMonth: number;
}) {
  const [selectedMonth, setSelectedMonth] = useState(initialMonth);
  const max = Math.max(...months.map(m => barValue(m, metric))) || 1;
  // Percentuais grandes ganham espaço horizontal; nunca são cortados ou sobrepostos.
  const columnWidth = Math.max(
    MIN_COLUMN_WIDTH,
    ...months.flatMap(m => YEAR_METRIC_IDS.map(id => m.changeLabels[id].length * 8 + 20)),
  );
  const chartWidth = columnWidth * 12 + 30;
  return (
    <>
      <div className="year-chart-wrap" role="region" aria-label="Gráfico mensal com rolagem horizontal" tabIndex={0}>
        <svg
          className="year-chart"
          viewBox={`0 0 ${chartWidth} 320`}
          style={{ minWidth: columnWidth > MIN_COLUMN_WIDTH ? chartWidth : 840 }}
          aria-label={`${indicatorLabel(metric)} por mês em ${year}`}
        >
          <line x1="20" x2={chartWidth - 10} y1="230" y2="230" stroke="var(--color-divider)" />
          {months.map((m, i) => (
            <ChartMonth
              key={i}
              m={m}
              metric={metric}
              scale={barValue(m, metric) / max}
              x={20 + i * columnWidth}
              columnWidth={columnWidth}
              selected={selectedMonth === i + 1}
              onSelect={() => setSelectedMonth(i + 1)}
            />
          ))}
        </svg>
      </div>
      <ChartDetail m={months[selectedMonth - 1]!} metric={metric} />
      <p className="form-hint">
        Os percentuais abaixo dos meses comparam a métrica com o mês anterior. ≈ indica comparação proporcional aos dias
        informados; — indica ausência de base válida. Toque, foque ou passe o mouse para consultar o valor. Barras
        apagadas são meses parciais.
      </p>
    </>
  );
}

function ChartMonth({
  m,
  metric,
  scale,
  x,
  columnWidth,
  selected,
  onSelect,
}: {
  m: YearMonth;
  metric: MetricId;
  /** Altura da barra em relação ao maior mês, de 0 a 1. */
  scale: number;
  x: number;
  columnWidth: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const center = x + columnWidth / 2;
  const name = monthLabel(m.period.month);
  const v: Variation | undefined = m.view.variations?.[metric];
  const tone = toneClass(v?.available ? variationTone(metric, v.tenthsOfPercent, m.view.variations) : "neutral");
  const shown = m.record ? m.formatted[metric] : "sem lançamento";
  return (
    <g
      className="year-chart-month"
      role="button"
      tabIndex={0}
      aria-label={`${name}, ${shown}, ${monthStatus(m)}${v?.available ? `, ${m.changeLabels[metric]} vs mês anterior` : ", sem comparação mensal disponível"}`}
      aria-pressed={selected}
      onFocus={onSelect}
      onMouseEnter={onSelect}
      onClick={onSelect}
      onKeyDown={event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
    >
      <title>{`${name}: ${shown}${m.partial ? " (parcial)" : ""}${v?.available ? `, ${m.changeLabels[metric]} vs mês anterior` : ""}`}</title>
      <rect className="year-chart-hit" x={x + 4} y={20} width={columnWidth - 8} height={284} rx={6} />
      <rect
        className={m.partial || m.view.cutoff?.kind === "future" ? "bar bar--partial" : "bar"}
        x={center - 20}
        y={30}
        width={40}
        height={200}
        rx={4}
        style={{ "--bar-scale": scale, opacity: scale > 0 ? undefined : 0 } as CSSProperties}
      />
      {scale === 0 && (
        <text x={center} y={220} textAnchor="middle">
          {m.view.metrics?.[metric].defined ? "0" : EMPTY_VALUE}
        </text>
      )}
      <text x={center} y={250} textAnchor="middle">
        {name.slice(0, 3)}
      </text>
      {v?.available && (
        <text x={center} y={270} textAnchor="middle" className={tone}>
          {changeArrow(v.tenthsOfPercent)}
        </text>
      )}
      <text x={center} y={291} textAnchor="middle" className={`year-chart-percent ${tone}`}>
        {m.changeLabels[metric]}
      </text>
    </g>
  );
}

function ChartDetail({ m, metric }: { m: YearMonth; metric: MetricId }) {
  return (
    <div className="year-chart-detail">
      <strong>
        {monthLabel(m.period.month)} · {m.record ? m.formatted[metric] : "Sem lançamento"}
      </strong>
      <MetricTrend
        id={metric}
        change={m.view.variations?.[metric]}
        changes={m.view.variations}
        comparison={`vs ${monthLabel(m.view.previousPeriod.month).toLocaleLowerCase("pt-BR")}`}
        estimate={isEstimate(m.view, metric)}
        math={changeMath(m.view, metric)}
      />
      <span>{monthStatus(m)}</span>
    </div>
  );
}
