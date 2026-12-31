import { formatVariation } from "../domain/format";
import {
  ADS_TREND_HELP,
  adsTrendReason,
  variationTone,
  type MetricId,
  type Variation,
  type MetricChanges,
} from "../domain/metrics";

const IMPACT = { favorable: "Melhorou", unfavorable: "Piorou", neutral: "Neutro" } as const;
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** Seta, percentual e cor. O motivo do gasto em Ads fica na dica e no texto dos leitores de tela. */
export function MetricTrend({
  id,
  change,
  changes,
  revenue,
  comparison,
  estimate = false,
  math,
}: {
  id: MetricId;
  change: Variation | undefined | null;
  changes?: MetricChanges | null;
  /** Variação de faturamento exibida ao lado, quando não é a mesma de `changes`. */
  revenue?: Variation | null;
  comparison: string;
  estimate?: boolean;
  /** A conta com os números da tela, na dica do valor. */
  math?: string | null | undefined;
}) {
  if (!change?.available)
    return (
      <span className="metric-trend metric-trend--empty" title={comparison}>
        —<span className="sr-only"> Sem base comparável</span>
      </span>
    );
  const value = change.tenthsOfPercent;
  const tone = variationTone(id, value, changes);
  const impact = id === "ads" ? sentence(adsTrendReason(value, changes, revenue)) : IMPACT[tone];
  const direction = value > 0n ? "Alta" : value < 0n ? "Queda" : "Estável";
  const label = `${direction} ${formatVariation(value)} ${comparison}. ${impact}.`;
  const hint = math ? `${label} Conta: ${math}.` : label;
  return (
    <span
      data-variation
      className={`metric-trend variation variation--${tone}`}
      title={id === "ads" ? `${hint} ${ADS_TREND_HELP}` : hint}
    >
      <span aria-hidden="true" className="metric-trend__value">
        {value !== 0n && (
          <svg viewBox="0 0 12 12" width="12" height="12" focusable="false">
            <path
              d={value > 0n ? "M2 7.5 6 3.5l4 4" : "m2 4.5 4 4 4-4"}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {estimate && "≈ "}
        {formatVariation(value)}
      </span>
      <span className="sr-only">
        {estimate && "Estimativa. "}
        {label}
      </span>
    </span>
  );
}
