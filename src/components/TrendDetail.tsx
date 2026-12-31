import { formatMoney, formatPairs, formatVariation } from "../domain/format";
import type { AdsLimit } from "../domain/marketplace";
import { variationTone } from "../domain/metrics";
import { daysInMonth, formatPeriodShort, periodKey, previousPeriod, type Period } from "../domain/period";
import type { Ratio } from "../domain/ratio";
import {
  barValue,
  ceilingFor,
  lineValue,
  type TrendBar,
  type TrendChange,
  type TrendLine,
  type TrendMonth,
} from "../domain/trend";
import type { Highlight, HighlightId } from "../domain/trendHighlights";
import { projectionMath, valueChangeMath } from "../ui/realMath";
import { TREND_BARS } from "../ui/trendPreferences";
import { formatBar, formatDifference, formatLine, overCeiling } from "../ui/trendText";
import { count } from "../ui/texts";

type DetailProps = {
  month: TrendMonth;
  bars: TrendBar;
  limit: AdsLimit | null;
  /** O mês foi travado com um clique: passar o mouse em outro não troca estes números. */
  locked: boolean;
  /** O ano anterior está no desenho: a variação mostra também a diferença em reais ou pares. */
  yearAgo?: boolean;
  onRelease: () => void;
};

/** Números do mês em foco. As células são sempre as mesmas, para a tela não pular ao passar o mouse. */
export function TrendDetail({ month, bars, limit, locked, yearAgo = false, onRelease }: DetailProps) {
  const over = (["perPair", "share"] as const).find(line =>
    overCeiling(lineValue(month, line), ceilingFor(limit, line)),
  );
  const line = (id: TrendLine) => (
    <dd className={over === id ? "trend-over" : undefined}>{formatLine(id, lineValue(month, id))}</dd>
  );
  const projection = bars === "ticket" ? null : (month.projection?.[bars] ?? null);
  const name = formatPeriodShort(month.period);
  return (
    <div className="trend-detail">
      <div className="trend-detail__head">
        <p>
          <strong>{name}</strong>{" "}
          {month.partial && !month.missing && <span className="trend-detail__state">em andamento</span>}
          {month.incomplete && <span className="trend-detail__state">lançado só em parte</span>}
          {projection && (
            <span title={projectionTitle(month, bars)}>
              fecha em <b>≈ {formatBar(bars, projection)}</b> no ritmo atual
            </span>
          )}
          {over && <span className="trend-over">Acima do teto de {formatLine(over, ceilingFor(limit, over))}</span>}
        </p>
        {locked && (
          <button type="button" className="btn-ghost trend-release" onClick={onRelease}>
            Soltar mês
          </button>
        )}
      </div>
      <p className="trend-detail__changes">
        {month.missing ? (
          "Sem lançamento neste mês."
        ) : (
          <>
            <span>{TREND_BARS.find(item => item.id === bars)!.label}:</span>
            <Change
              change={month.versusPrevious}
              before={previousPeriod(month.period)}
              bars={bars}
              now={barValue(month, bars)}
            />
            <Change
              change={month.versusYear}
              before={{ year: month.period.year - 1, month: month.period.month }}
              bars={bars}
              now={barValue(month, bars)}
              difference={yearAgo}
            />
          </>
        )}
      </p>
      <dl className="trend-detail__values">
        <div>
          <dt>Faturamento</dt>
          <dd>{month.missing ? "—" : formatMoney(month.revenueCents)}</dd>
        </div>
        <div>
          <dt>Pares vendidos</dt>
          <dd>{month.missing ? "—" : formatPairs(month.pairs)}</dd>
        </div>
        <div>
          <dt>Ticket médio</dt>
          <dd>{formatBar("ticket", barValue(month, "ticket"))}</dd>
        </div>
        <div>
          <dt>Gasto em Ads</dt>
          <dd>{month.missing ? "—" : formatMoney(month.adsCents)}</dd>
        </div>
        <div>
          <dt>Ads em %</dt>
          {line("share")}
        </div>
        <div>
          <dt>Ads por par</dt>
          {line("perPair")}
        </div>
        <div>
          <dt>Retorno s/ Ads</dt>
          {line("roas")}
        </div>
      </dl>
    </div>
  );
}

/** "R$ 8.000,00 ÷ 13 × 31 dias = R$ 19.076,92". */
function projectionTitle(
  { projection, period, revenueCents, adsCents, pairs }: TrendMonth,
  bars: TrendBar,
): string | undefined {
  if (!projection || bars === "ticket") return undefined;
  const value = { revenue: revenueCents, ads: adsCents, pairs }[bars];
  return projectionMath(bars, value, projection.days, daysInMonth(period)) ?? undefined;
}

type ChangeProps = {
  change: TrendChange | null;
  before: Period;
  bars: TrendBar;
  now: Ratio | null;
  /** Mostra também a diferença em reais ou pares. */
  difference?: boolean;
};

function Change({ change, before, bars, now, difference = false }: ChangeProps) {
  const name = formatPeriodShort(before);
  if (!change) return <span>sem lançamento em {name}</span>;
  const variation = change.changes[bars];
  if (!variation?.available) return <span>sem base para comparar com {name}</span>;
  // Ticket maior é melhor, como faturamento.
  const tone = variationTone(bars === "ticket" ? "revenue" : bars, variation.tenthsOfPercent, change.changes);
  const base = change.base[bars];
  const math =
    now && base
      ? valueChangeMath(
          bars === "ticket" ? "revenue" : bars,
          { defined: true, value: now },
          { defined: true, value: base },
          variation,
        )
      : null;
  const estimated = change.estimate && bars !== "ticket";
  const title = [estimated && `Um dos meses é parcial: ${name} entra reduzido aos mesmos dias.`, math]
    .filter(Boolean)
    .join(" ");
  const stores = change.stores && change.stores.current !== change.stores.before ? change.stores : null;
  return (
    <span title={title || undefined}>
      <b className={`variation--${tone}`}>
        {estimated ? "≈ " : ""}
        {formatVariation(variation.tenthsOfPercent)}
        {difference && now && base ? ` (${formatDifference(bars, now, base)})` : ""}
      </b>{" "}
      vs {name}
      {stores && ` (${count(stores.before, "loja lançada", "lojas lançadas")}, contra ${stores.current} agora)`}
    </span>
  );
}

const HIGHLIGHT_TEXT: Record<HighlightId, { label: string; note: string }> = {
  topRevenue: { label: "Maior faturamento", note: "" },
  lowRevenue: { label: "Menor faturamento", note: "" },
  bestAds: { label: "Menor Ads/par", note: "mais eficiente" },
  worstAds: { label: "Maior Ads/par", note: "mais caro" },
};

type HighlightsProps = {
  highlights: readonly Highlight[];
  /** Competência travada, `YYYY-MM`. */ locked: string | null;
  onToggle: (key: string) => void;
};

/** Recordes do período: cada um trava o mês no gráfico e mostra os números dele. */
export function TrendHighlights({ highlights, locked, onToggle }: HighlightsProps) {
  if (highlights.length === 0)
    return <p className="form-hint">Os recordes do período aparecem a partir de dois meses encerrados.</p>;
  return (
    <div className="trend-records" role="group" aria-label="Recordes e extremos do período">
      {highlights.map(({ id, month, value }) => {
        const key = periodKey(month.period);
        const { label, note } = HIGHLIGHT_TEXT[id];
        return (
          <button
            key={id}
            type="button"
            className="trend-record"
            aria-pressed={locked === key}
            onClick={() => onToggle(key)}
          >
            <span className="trend-record__label">
              {label} {note && <small>{note}</small>}
            </span>
            <strong>
              {id === "topRevenue" || id === "lowRevenue" ? formatBar("revenue", value) : formatLine("perPair", value)}
            </strong>
            <span>
              {formatPeriodShort(month.period)}
              {month.partial ? " (parcial)" : ""}
            </span>
          </button>
        );
      })}
    </div>
  );
}
