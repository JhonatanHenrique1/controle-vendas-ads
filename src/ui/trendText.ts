import { EMPTY_VALUE, formatMetric, formatMoneyRatio, formatPairs, formatShare } from "../domain/format";
import { ratio, roundScaled, type Ratio } from "../domain/ratio";
import type { TrendBar, TrendLine } from "../domain/trend";

export function formatBar(bar: TrendBar, value: Ratio | null): string {
  if (value === null) return EMPTY_VALUE;
  return bar === "pairs" ? formatPairs(roundScaled(value, 0)) : formatMoneyRatio(value);
}

export function formatLine(line: TrendLine, value: Ratio | null): string {
  if (value === null || line === "none") return EMPTY_VALUE;
  if (line === "share") return formatShare(value);
  return line === "roas" ? formatMetric("roas", { defined: true, value }) : formatMoneyRatio(value);
}

/** Quanto a barra mudou, na unidade dela: "+R$ 5.294,10" ou "-80 pares". */
export function formatDifference(bar: TrendBar, value: Ratio, before: Ratio): string {
  const units = roundScaled(ratio(value.num * before.den - before.num * value.den, value.den * before.den), 0);
  const size = units < 0n ? -units : units;
  const text =
    bar === "pairs" ? `${formatPairs(size)} ${size === 1n ? "par" : "pares"}` : formatMoneyRatio(ratio(size));
  return `${units > 0n ? "+" : units < 0n ? "-" : ""}${text}`;
}

/** Só para desenhar; as contas ficam nas frações exatas. */
export const toNumber = (value: Ratio | null): number | null =>
  value === null ? null : Number(value.num) / Number(value.den);

/** Passou do teto? Só responde quando o teto está na unidade da linha. */
export function overCeiling(value: Ratio | null, ceiling: Ratio | null): boolean {
  return value !== null && ceiling !== null && value.num * ceiling.den > ceiling.num * value.den;
}
