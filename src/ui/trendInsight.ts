import { formatMoneyRatio, formatShare, formatVariation } from "../domain/format";
import type { AdsLimit } from "../domain/marketplace";
import { revenueChange, type RevenueChange } from "../domain/monthWindow";
import {
  comparePeriods,
  formatPeriodShort,
  monthLabel,
  previousPeriod,
  samePeriod,
  type CalendarDay,
  type Period,
} from "../domain/period";
import type { MonthlyRecord } from "../domain/record";
import { ceilingFor, lineValue, type TrendMonth } from "../domain/trend";
import { trendHighlights } from "../domain/trendHighlights";
import { count } from "./texts";
import { overCeiling } from "./trendText";

type Input = {
  /** Os meses do gráfico. */
  months: readonly TrendMonth[];
  /** Lançamentos somados por mês, para achar o período anterior. */
  records: readonly MonthlyRecord[];
  today: CalendarDay;
  limit: AdsLimit | null;
  /** "Ano inteiro": compara com os mesmos meses do ano anterior, não com os meses logo antes. */
  lastYear?: boolean | undefined;
  /** Quantas lojas têm lançamento nos meses pedidos; sem ela, a frase não fala de lojas. */
  stores?: ((periods: readonly Period[]) => number) | undefined;
};

/** Acima disso a lista de meses vira ruído: os pontos vermelhos do gráfico já mostram quais são. */
const NAMED_MONTHS = 4;

/** Uma frase com o que o gráfico mostra nos meses encerrados; `null` com menos de dois deles. */
export function trendInsight({ months, records, today, limit, lastYear = false, stores }: Input): string | null {
  const first = months.findIndex(month => !month.missing);
  const closed = first === -1 ? [] : months.slice(first).filter(month => comparePeriods(month.period, today) < 0);
  const peak = trendHighlights(closed).find(item => item.id === "topRevenue");
  if (!peak) return null;

  const periods = closed.map(month => month.period);
  const from = periods[0]!,
    to = periods.at(-1)!;
  const recent = !lastYear && samePeriod(to, previousPeriod(today));
  const opening = recent
    ? `Nos últimos ${periods.length} meses fechados`
    : `De ${formatPeriodShort(from)} a ${formatPeriodShort(to)}`;

  const before = periods.map(period => shifted(period, lastYear ? 12 : periods.length));
  const change = revenueChange(records, periods, before, today);
  const growth = change?.variation.available
    ? growthText(
        change.variation.tenthsOfPercent,
        change,
        lastYear ? `o mesmo período de ${from.year - 1}` : "o período anterior",
        stores && [stores(before), stores(periods)],
      )
    : null;
  const top = formatPeriodShort(peak.month.period);
  const ceiling = ceilingText(closed, limit);
  return `${opening}, ${growth ? `${growth}, com pico em ${top}` : `o pico de faturamento foi em ${top}`}${ceiling}.`;
}

function shifted(period: Period, count: number): Period {
  const index = period.year * 12 + period.month - 1 - count;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function growthText(
  tenths: bigint,
  change: RevenueChange,
  against: string,
  stores: readonly [number, number] | undefined,
): string {
  const notes = [
    change.basis === "perDay"
      ? "pelo ritmo diário"
      : change.basis === "total"
        ? null
        : change.launched === change.size
          ? `média por mês, ${change.previousLaunched} de ${change.size} meses`
          : `média por mês, ${change.previousLaunched} de ${change.size} meses antes e ${change.launched} agora`,
    stores && stores[0] !== stores[1]
      ? `${count(stores[0], "loja lançada", "lojas lançadas")} antes, ${stores[1]} agora`
      : null,
  ].filter(Boolean);
  const verb =
    tenths === 0n
      ? "ficou estável"
      : `${tenths > 0n ? "cresceu" : "caiu"} ${change.basis === "total" ? "" : "≈ "}${formatVariation(tenths).replace("-", "")}`;
  return `o faturamento ${verb} vs. ${against}${notes.length ? ` (${notes.join("; ")})` : ""}`;
}

function ceilingText(closed: readonly TrendMonth[], limit: AdsLimit | null): string {
  const line = typeof limit === "number" ? "perPair" : "share";
  const ceiling = ceilingFor(limit, line);
  if (!ceiling) return "";
  const over = closed.filter(month => overCeiling(lineValue(month, line), ceiling));
  const name = `acima do teto de ${line === "perPair" ? `${formatMoneyRatio(ceiling)}/par` : `${formatShare(ceiling)} em Ads`}`;
  if (!over.length) return ` e nenhum mês ${name}`;
  const names = over.map(({ period }) =>
    closed.length > 12 ? formatPeriodShort(period) : monthLabel(period.month).slice(0, 3),
  );
  const list =
    over.length > NAMED_MONTHS
      ? ""
      : ` (${names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : names[0]})`;
  return ` e ${count(over.length, "mês", "meses")} ${name}${list}`;
}
