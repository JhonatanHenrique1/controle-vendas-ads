import type { Pendency } from "../domain/pendencies";
import { formatDayMonth, formatPeriodSentence } from "../domain/period";

/** "Dezembro de 2026 parado em 10/12". */
export function describePendency({ kind, period, throughDay }: Pendency): string {
  const month = formatPeriodSentence(period);
  const text =
    kind === "missing"
      ? `${month} sem lançamento`
      : `${month} ${kind === "behind" ? "parado em" : "salvo só até"} ${formatDayMonth({ day: throughDay!, month: period.month })}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
