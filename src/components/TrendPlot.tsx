import { useEffect, useId, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { formatVariation } from "../domain/format";
import { formatPeriodShort, monthLabel, periodKey } from "../domain/period";
import type { Ratio } from "../domain/ratio";
import { barValue, lineValue, type TrendBar, type TrendLine, type TrendMonth } from "../domain/trend";
import { columnCenter, lineDomain, nearestColumn, placeLabels, plotLayout, textWidth } from "../ui/trendGeometry";
import { formatBar, formatLine, overCeiling, toNumber } from "../ui/trendText";

/**
 * Faixas na vertical: a linha em cima, uma fileira só para o valor da barra em foco e as barras
 * embaixo. Cada uma tem a sua escala e nenhum texto divide espaço com barra ou ponto.
 */
const LINE_TOP = 32,
  LINE_BOTTOM = 98,
  LABEL_AREA = { top: 5, bottom: 124 };
const BAR_BOTTOM = 266,
  HEIGHT = 306;
const WITH_LINE = { readout: 136, barTop: 152 },
  BARS_ONLY = { readout: 15, barTop: 32 };

/** As barras passam da base por esta medida e são cortadas nela: só o topo fica arredondado. */
const ROUND = 4;
/** Espaço entre a barra do mês e a do ano anterior. */
const PAIR_GAP = 3;

/** Medidas do SVG como CSS: assim o navegador anima altura, posição e traçado ao trocar a métrica. */
const geometry = (values: Record<string, string | number>) => values as CSSProperties;
/** Em variáveis, e não direto em `y` e `height`: assim o estilo inicial do CSS consegue fazer a barra crescer da base. */
const barBox = (x: number, width: number, y: number, height: number) =>
  geometry({
    "--bar-x": `${x.toFixed(2)}px`,
    "--bar-width": `${width.toFixed(2)}px`,
    "--bar-y": `${y.toFixed(2)}px`,
    "--bar-height": `${(height + ROUND).toFixed(2)}px`,
  });
const at = (x: number, y = 0): CSSProperties => ({ transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)` });

type Props = {
  months: readonly TrendMonth[];
  bars: TrendBar;
  barsLabel: string;
  line: TrendLine;
  lineLabel: string;
  ceiling: Ratio | null;
  average: Ratio | null;
  /** Desenha ao lado de cada barra o mesmo mês do ano anterior, só no contorno. */
  yearAgo: boolean;
  scopeName: string;
  /** Mês com a guia vertical e os valores no desenho. */
  focus: number;
  /** Mês cujos números estão no rodapé. */
  detail: number;
  hovering: boolean;
  locked: string | null;
  onHover: (key: string | null) => void;
  onToggle: (key: string) => void;
  onRelease: () => void;
};

export function TrendPlot({
  months,
  bars,
  barsLabel,
  line,
  lineLabel,
  ceiling,
  average,
  yearAgo,
  scopeName,
  focus,
  detail,
  hovering,
  locked,
  onHover,
  onToggle,
  onRelease,
}: Props) {
  const hatchId = useId(),
    baseId = useId();
  const svg = useRef<SVGSVGElement>(null),
    wrap = useRef<HTMLDivElement>(null);
  const layout = plotLayout(months.length, ceiling !== null || average !== null);
  const { column, width } = layout;
  const hasLine = line !== "none";
  const { readout, barTop } = hasLine ? WITH_LINE : BARS_ONLY;

  const barValues = months.map(month => barValue(month, bars));
  const projections = months.map(month => (bars === "ticket" ? null : (month.projection?.[bars] ?? null)));
  const ghosts = months.map(month => (yearAgo ? (month.versusYear?.base[bars] ?? null) : null));
  const barMax =
    Math.max(...[...barValues, ...projections, ...ghosts, average].map(value => toNumber(value) ?? 0)) || 1;
  const barY = (value: number) => BAR_BOTTOM - (value / barMax) * (BAR_BOTTOM - barTop);
  // Com o ano anterior, o par fica centrado no mês: contorno à esquerda, mês atual à direita.
  const barWidth = yearAgo ? Math.min(40, Math.max(11, column * 0.36)) : Math.min(64, Math.max(14, column * 0.54));
  const barX = yearAgo ? PAIR_GAP / 2 : -barWidth / 2;

  const lineValues = months.map(month => lineValue(month, line));
  const domain = lineDomain(
    lineValues.flatMap(value => toNumber(value) ?? []),
    toNumber(ceiling),
    line !== "ticket",
  );
  const lineY = (value: number) =>
    LINE_BOTTOM - ((value - domain.min) / (domain.max - domain.min)) * (LINE_BOTTOM - LINE_TOP);
  const points = lineValues.flatMap((value, index) => {
    const number = toNumber(value);
    return number === null
      ? []
      : [{ index, value, x: columnCenter(layout, index), y: lineY(number), over: overCeiling(value, ceiling) }];
  });
  // A linha liga só meses vizinhos com valor: uma lacuna não vira reta inventada.
  const runs: (typeof points)[] = [];
  for (const point of points) {
    const open = runs.at(-1);
    if (open && open.at(-1)!.index === point.index - 1) open.push(point);
    else runs.push([point]);
  }
  const latest = points.at(-1)?.index;
  // Rótulo só para o mês em foco, o último e os que passaram do teto; o resto aparece ao passar o mouse.
  const labelled = points.filter(point => point.index === focus || point.index === latest || point.over);
  const labels = placeLabels(
    labelled.map(({ x, y, value, index }) => ({
      x,
      y,
      text: formatLine(line, value),
      priority: index === focus ? 3 : index === latest ? 2 : 1,
    })),
    {
      reference: ceiling === null ? null : lineY(toNumber(ceiling)!),
      bounds: { left: layout.left, right: layout.right, ...LABEL_AREA },
      curve: runs.map(run => run.map(({ x, y }) => [x, y] as const)),
    },
  );

  const compared = yearAgo ? months[focus]!.versusYear : null,
    change = compared?.changes[bars];
  const readoutText = `${formatBar(bars, barValues[focus] ?? null)}${
    compared && change?.available
      ? ` · ${compared.estimate && bars !== "ticket" ? "≈ " : ""}${formatVariation(change.tenthsOfPercent)} vs ${formatPeriodShort(compared.period)}`
      : ""
  }`;
  const readoutHalf = textWidth(readoutText) / 2 + 8;
  const readoutX = Math.min(
    layout.right - readoutHalf,
    Math.max(layout.left + readoutHalf, columnCenter(layout, focus)),
  );

  // Histórico longo rola na horizontal: começa pelos meses mais novos.
  useEffect(() => {
    if (wrap.current) wrap.current.scrollLeft = wrap.current.scrollWidth;
  }, [width]);

  const track = (event: PointerEvent) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box?.width) return;
    onHover(periodKey(months[nearestColumn(layout, ((event.clientX - box.left) / box.width) * width)]!.period));
  };
  const onKey = (event: KeyboardEvent, index: number) => {
    const step = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: months.length - 1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      svg.current
        ?.querySelectorAll<SVGGElement>(".trend-month")
        [Math.min(months.length - 1, Math.max(0, step))]?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onToggle(periodKey(months[index]!.period));
    } else if (event.key === "Escape" && locked) {
      event.stopPropagation();
      onRelease();
    }
  };

  return (
    <div className="trend-wrap" ref={wrap}>
      <svg
        ref={svg}
        className="trend-chart"
        role="group"
        viewBox={`0 0 ${width} ${HEIGHT}`}
        style={{ minWidth: width > 1000 ? width * 0.86 : 760 }}
        aria-label={`${barsLabel}${hasLine ? ` e ${lineLabel}` : ""} de ${scopeName}, ${formatPeriodShort(months[0]!.period)} a ${formatPeriodShort(months.at(-1)!.period)}`}
        onPointerMove={track}
        onPointerLeave={() => onHover(null)}
      >
        <defs>
          <pattern id={hatchId} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <line className="trend-hatch" x1="0" y1="0" x2="0" y2="6" />
          </pattern>
          <clipPath id={baseId}>
            <rect x={-column} y={0} width={column * 2} height={BAR_BOTTOM} />
          </clipPath>
        </defs>
        {hasLine && (
          <line className="trend-axis" x1={layout.left} x2={layout.right} y1={LINE_BOTTOM} y2={LINE_BOTTOM} />
        )}
        {months.map((month, index) => {
          const key = periodKey(month.period);
          const value = barValues[index]!,
            number = toNumber(value),
            projected = toNumber(projections[index]!);
          const top = barY(number ?? 0),
            ghost = toNumber(ghosts[index]!);
          const over = overCeiling(lineValues[index]!, ceiling);
          const name = formatPeriodShort(month.period);
          const summary = month.missing
            ? `${name}, sem lançamento`
            : `${name}, ${barsLabel} ${formatBar(bars, value)}${hasLine ? `, ${lineLabel} ${formatLine(line, lineValues[index]!)}` : ""}${over ? ", acima do teto" : ""}${ghost === null ? "" : `, ${formatPeriodShort(month.versusYear!.period)} ${formatBar(bars, ghosts[index]!)}`}${month.partial ? ", mês em andamento" : ""}`;
          return (
            <g
              key={key}
              className={index === detail ? "trend-month trend-month--detail" : "trend-month"}
              style={at(columnCenter(layout, index))}
              role="button"
              tabIndex={index === detail ? 0 : -1}
              aria-pressed={locked === key}
              aria-label={summary}
              onFocus={() => onHover(key)}
              onBlur={() => onHover(null)}
              onKeyDown={event => onKey(event, index)}
              onClick={() => onToggle(key)}
            >
              <rect className="trend-hit" x={-column / 2} y={0} width={column} height={HEIGHT} />
              <rect
                className="trend-column"
                x={-column / 2 + 1.5}
                y={2}
                width={column - 3}
                height={HEIGHT - 4}
                rx={6}
              />
              {index > 0 && month.period.month === 1 && (
                <line className="trend-year-turn" x1={-column / 2} x2={-column / 2} y1={2} y2={HEIGHT - 2} />
              )}
              <g clipPath={`url(#${baseId})`}>
                {ghost !== null && ghost > 0 && (
                  <rect
                    className="trend-ghost"
                    rx={4}
                    style={barBox(
                      -barWidth - PAIR_GAP / 2,
                      barWidth,
                      Math.min(barY(ghost), BAR_BOTTOM - 2),
                      Math.max(2, BAR_BOTTOM - barY(ghost)),
                    )}
                  />
                )}
                {projected !== null && number !== null && projected > number && (
                  <rect
                    className="trend-projection"
                    rx={4}
                    fill={`url(#${hatchId})`}
                    style={barBox(barX, barWidth, barY(projected), top - barY(projected))}
                  />
                )}
                {number !== null && number > 0 && (
                  <rect
                    className={month.partial ? "trend-bar trend-bar--partial" : "trend-bar"}
                    rx={4}
                    style={barBox(barX, barWidth, Math.min(top, BAR_BOTTOM - 2), Math.max(2, BAR_BOTTOM - top))}
                  />
                )}
              </g>
              <text className="trend-name" y={BAR_BOTTOM + 18} textAnchor="middle">
                {monthLabel(month.period.month).slice(0, 3)}
              </text>
              {(index === 0 || month.period.month === 1) && (
                <text className="trend-year" y={BAR_BOTTOM + 34} textAnchor="middle">
                  {month.period.year}
                </text>
              )}
            </g>
          );
        })}
        <g className="trend-overlay" aria-hidden="true">
          <line className="trend-axis" x1={layout.left} x2={layout.right} y1={BAR_BOTTOM} y2={BAR_BOTTOM} />
          {hovering && (
            <line
              className="trend-crosshair"
              y1={hasLine ? LABEL_AREA.top : barTop}
              y2={BAR_BOTTOM}
              style={at(columnCenter(layout, focus))}
            />
          )}
          {average !== null && (
            <Reference
              className="trend-average"
              label="Média"
              value={formatBar(bars, average)}
              left={layout.left}
              right={layout.right}
              y={barY(toNumber(average)!)}
            />
          )}
          {ceiling !== null && (
            <Reference
              className="trend-ceiling"
              label="Teto"
              value={formatLine(line, ceiling)}
              left={layout.left}
              right={layout.right}
              y={lineY(toNumber(ceiling)!)}
            />
          )}
          {runs
            .filter(run => run.length > 1)
            .map(run => {
              const path = run.map(({ x, y }, i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
              // A chave é o conjunto de meses: com os mesmos meses, o traçado desliza até os valores novos.
              return (
                <path
                  key={run.map(({ index }) => periodKey(months[index]!.period)).join()}
                  className="trend-line"
                  pathLength={1}
                  d={path}
                  style={geometry({ d: `path("${path}")` })}
                />
              );
            })}
          {points.map(({ index, x, y, over }) => (
            <circle
              key={periodKey(months[index]!.period)}
              r={1}
              style={{ ...at(x, y), ...geometry({ r: index === focus || index === detail ? 5.5 : 4 }) }}
              className={
                over ? "trend-point trend-point--over" : ceiling ? "trend-point trend-point--within" : "trend-point"
              }
            />
          ))}
          {labelled.map((point, i) => {
            const label = labels[i];
            if (!label) return null;
            const { box } = label;
            return (
              <g key={periodKey(months[point.index]!.period)} className="trend-label" style={at(label.x, box.top)}>
                <rect
                  className="trend-halo"
                  x={box.left - label.x}
                  width={box.right - box.left}
                  height={box.bottom - box.top}
                  rx={4}
                />
                <text
                  className={point.over ? "trend-value trend-value--over" : "trend-value"}
                  y={label.y - box.top}
                  textAnchor="middle"
                >
                  {formatLine(line, point.value)}
                </text>
              </g>
            );
          })}
          {barValues[focus] && (
            <g className="trend-readout" style={at(readoutX, readout)}>
              <rect x={-readoutHalf} y={-10.5} width={readoutHalf * 2} height={21} rx={5} />
              <text className="trend-value" y={4.5} textAnchor="middle">
                {readoutText}
              </text>
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}

/** Linha horizontal com o nome na margem da direita, fora da área dos meses. */
function Reference({
  className,
  label,
  value,
  left,
  right,
  y,
}: {
  className: string;
  label: string;
  value: string;
  left: number;
  right: number;
  y: number;
}) {
  return (
    <g className={className} style={at(0, y)}>
      <line x1={left} x2={right + 4} />
      <text x={right + 9} y={-3}>
        {label}{" "}
      </text>
      <text x={right + 9} y={12}>
        {value}
      </text>
    </g>
  );
}
