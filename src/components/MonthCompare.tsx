import { useId, useState } from "react";
import { averageSide, decompose, monthSide, type Decomposition, type SideView } from "../domain/decomposition";
import { formatAverage, formatMoneyRatio, formatPairs, formatShare, formatVariation } from "../domain/format";
import {
  comparePeriods,
  formatPeriodOption,
  formatPeriodShort,
  parsePeriodKey,
  periodKey,
  previousPeriod,
  type CalendarDay,
  type Period,
} from "../domain/period";
import { roundScaled, type Ratio } from "../domain/ratio";
import type { MonthlyRecord } from "../domain/record";
import type { MetricId } from "../domain/metrics";
import { diagnose } from "../ui/diagnosis";
import { valueChangeMath } from "../ui/realMath";
import { HelpNote } from "./HelpNote";

const PREVIOUS = "anterior",
  AVERAGE = "media3";
type Tone = "favorable" | "unfavorable" | "neutral";
const toneOf = (tenths: bigint | null, higherIs: "better" | "worse" | "neutral"): Tone =>
  tenths === null || tenths === 0n || higherIs === "neutral"
    ? "neutral"
    : tenths > 0n === (higherIs === "better")
      ? "favorable"
      : "unfavorable";
const points = (tenths: bigint) => formatVariation(tenths).replace("%", " p.p.");
const pairsText = (side: SideView) =>
  side.months > 1 ? formatAverage(side.pairs) : formatPairs(roundScaled(side.pairs, 0));
const money = (value: Ratio | null) => (value === null ? "—" : formatMoneyRatio(value));

const ROWS: readonly {
  label: string;
  value: (side: SideView) => string;
  change: (d: Decomposition) => bigint | null;
  higherIs: "better" | "worse" | "neutral";
}[] = [
  { label: "Faturamento", value: side => money(side.revenue), change: d => d.revenue, higherIs: "better" },
  { label: "Pares vendidos", value: pairsText, change: d => d.pairs, higherIs: "better" },
  { label: "Ticket médio por par", value: side => money(side.ticket), change: d => d.ticket, higherIs: "better" },
  { label: "Gasto em Ads", value: side => money(side.ads), change: d => d.ads, higherIs: "neutral" },
  { label: "Ads por par", value: side => money(side.adsPerPair), change: d => d.adsPerPair, higherIs: "worse" },
  {
    label: "Ads sobre faturamento",
    value: side => formatShare(side.adsShare),
    change: d => d.adsShare,
    higherIs: "worse",
  },
];

/** A conta da variação com os números das duas colunas; com um mês parcial, os valores por dia. */
function rowMath(
  label: string,
  { compared, current, base, estimate }: Decomposition,
  change: bigint,
): string | undefined {
  const { now, before } = compared;
  const sides: Readonly<Record<string, readonly [MetricId, Ratio | null, Ratio | null]>> = {
    Faturamento: ["revenue", now.revenue, before.revenue],
    "Pares vendidos": [estimate || base.months > 1 ? "avgPerDay" : "pairs", now.pairs, before.pairs],
    "Gasto em Ads": ["ads", now.ads, before.ads],
    "Ticket médio por par": ["revenue", current.ticket, base.ticket],
    "Ads por par": ["adsPerPair", current.adsPerPair, base.adsPerPair],
  };
  const row = sides[label];
  if (!row?.[1] || !row[2]) return undefined;
  const math = valueChangeMath(
    row[0],
    { defined: true, value: row[1] },
    { defined: true, value: row[2] },
    { available: true, tenthsOfPercent: change },
  );
  const perDay = estimate && (label === "Faturamento" || label === "Pares vendidos" || label === "Gasto em Ads");
  return math ? `${perDay ? "Média por dia: " : ""}${math}` : undefined;
}

type Props = { records: readonly MonthlyRecord[]; period: Period; today: CalendarDay; scopeName: string };

/** Compara dois meses à escolha, ou um mês com a média dos três anteriores, e diz o que puxou a diferença. */
export function MonthCompare({ records, period, today, scopeName }: Props) {
  const id = useId();
  const months = [...records].sort((a, b) => comparePeriods(b, a));
  const fallback = months.find(record => comparePeriods(record, period) <= 0) ?? months[0];
  const [chosen, setChosen] = useState<string | null>(null);
  const [against, setAgainst] = useState(PREVIOUS);
  if (months.length < 2 || !fallback) return null;

  const current = parsePeriodKey(chosen ?? "") ?? { year: fallback.year, month: fallback.month };
  const before = previousPeriod(current);
  const other = against === PREVIOUS ? before : against === AVERAGE ? null : parsePeriodKey(against);
  const currentSide = monthSide(records, current, today);
  const baseSide = other ? monthSide(records, other, today) : averageSide(records, current, today, 3);
  const result = currentSide && baseSide ? decompose(currentSide, baseSide) : null;
  const baseLabel = other
    ? formatPeriodShort(other)
    : `Média de ${baseSide?.months === 1 ? "1 mês" : `${baseSide?.months ?? 3} meses`}`;
  const scale = result
    ? Number(
        [result.volumeEffect, result.ticketEffect].map(v => (v < 0n ? -v : v)).reduce((a, b) => (a > b ? a : b)),
      ) || 1
    : 1;

  return (
    <section className="panel month-compare" aria-labelledby={`${id}-titulo`}>
      <div className="help-row">
        <h2 id={`${id}-titulo`} className="panel-title">
          Comparar meses
        </h2>
        <HelpNote label="Como ler a comparação entre meses">
          Faturamento é pares vezes ticket médio. O efeito volume é o quanto o faturamento mudou só por vender mais ou
          menos pares; o efeito ticket é o resto. Os dois somam a variação do faturamento. Variações abaixo de 2% contam
          como estável. Quando um dos lados é um mês em andamento, faturamento, pares e Ads comparam o ritmo diário (≈).
        </HelpNote>
      </div>
      <div className="month-compare__pick">
        <label htmlFor={`${id}-a`}>Mês</label>
        <select
          id={`${id}-a`}
          className="control"
          value={periodKey(current)}
          onChange={event => setChosen(event.target.value)}
        >
          {months.map(record => (
            <option key={periodKey(record)} value={periodKey(record)}>
              {formatPeriodOption(record)}
            </option>
          ))}
        </select>
        <label htmlFor={`${id}-b`}>comparado com</label>
        <select id={`${id}-b`} className="control" value={against} onChange={event => setAgainst(event.target.value)}>
          <option value={PREVIOUS}>Mês anterior ({formatPeriodShort(before)})</option>
          <option value={AVERAGE}>Média dos 3 meses anteriores</option>
          <optgroup label="Outro mês">
            {months
              .filter(record => comparePeriods(record, current) !== 0)
              .map(record => (
                <option key={periodKey(record)} value={periodKey(record)}>
                  {formatPeriodOption(record)}
                </option>
              ))}
          </optgroup>
        </select>
      </div>
      {!result ? (
        <p className="form-hint" role="status">
          {!baseSide
            ? `Não há lançamento de ${scopeName} em ${other ? formatPeriodShort(other) : "nenhum dos 3 meses anteriores"} para comparar.`
            : "A base da comparação não tem pares ou faturamento, ou falta a data de corte de um mês parcial."}
        </p>
      ) : (
        <>
          <p className="month-compare__diagnosis" role="status">
            {diagnose(result)}
          </p>
          <div className="month-compare__body">
            <div
              className="month-compare__effects"
              role="img"
              aria-label={`Efeito volume ${points(result.volumeEffect)}, efeito ticket ${points(result.ticketEffect)}, faturamento ${formatVariation(result.revenue)}`}
            >
              {(
                [
                  ["Efeito volume", result.volumeEffect],
                  ["Efeito ticket", result.ticketEffect],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="month-compare__effect" title={`${label}: ${points(value)} do faturamento`}>
                  <span>{label}</span>
                  <div className="month-compare__track">
                    <i
                      className={
                        value < 0n
                          ? "month-compare__bar month-compare__bar--down"
                          : "month-compare__bar month-compare__bar--up"
                      }
                      style={{ width: `${(Math.abs(Number(value)) / scale) * 50}%` }}
                    />
                  </div>
                  <b className={`variation variation--${toneOf(value, "better")}`}>{points(value)}</b>
                </div>
              ))}
              <p className="month-compare__sum">
                Somados: faturamento{" "}
                <strong className={`variation variation--${toneOf(result.revenue, "better")}`}>
                  {result.estimate && "≈ "}
                  {formatVariation(result.revenue)}
                </strong>
              </p>
            </div>
            <div className="month-compare__scroll">
              <table className="month-compare__table">
                <thead>
                  <tr>
                    <th scope="col">Indicador</th>
                    <th scope="col">{formatPeriodShort(current)}</th>
                    <th scope="col">{baseLabel}</th>
                    <th scope="col">Variação</th>
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map(row => {
                    const change = row.change(result);
                    return (
                      <tr key={row.label}>
                        <th scope="row">{row.label}</th>
                        <td>{row.value(result.current)}</td>
                        <td>{row.value(result.base)}</td>
                        <td>
                          {change === null ? (
                            "—"
                          ) : (
                            <span
                              className={`variation variation--${toneOf(change, row.higherIs)}`}
                              title={rowMath(row.label, result, change)}
                            >
                              {result.estimate &&
                                row.label !== "Ticket médio por par" &&
                                !row.label.startsWith("Ads ") &&
                                "≈ "}
                              {formatVariation(change)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
