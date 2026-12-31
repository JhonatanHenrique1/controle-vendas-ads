import type { Totals } from "../domain/consolidated";
import {
  formatAverage,
  formatMetric,
  formatMoney,
  formatMoneyRatio,
  formatShare,
  formatVariation,
  scaledToDecimal,
} from "../domain/format";
import {
  computeVariation,
  PROPORTIONAL_METRICS,
  type MetricId,
  type MetricValue,
  type MonthView,
  type Variation,
} from "../domain/metrics";
import { ratio, roundScaled, type Ratio } from "../domain/ratio";
import type { MonthlyRecord } from "../domain/record";
import { count } from "./texts";

/**
 * As contas escritas com os números que a pessoa está vendo. Nenhum valor novo nasce aqui: cada
 * texto repete a conta já feita no domínio, com as mesmas frações exatas e o mesmo arredondamento.
 */
type TotalId = "pairs" | "revenue" | "ads";
const days = (total: number) => count(total, "dia", "dias");
const exact = (value: Ratio): MetricValue => ({ defined: true, value });
const twoDecimals = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** A média de pares ganha uma casa a mais que na tela: com uma só, "25,4 − 25,4" não explicaria +0,1%. */
const show = (id: MetricId, value: Ratio) =>
  id === "avgPerDay" ? twoDecimals.format(scaledToDecimal(roundScaled(value, 2), 2)) : formatMetric(id, exact(value));
/** Total com a unidade: "R$ 8.000,00" ou "320 pares". */
function total(id: TotalId, value: Ratio): string {
  const text = show(id, value);
  return id === "pairs" ? `${text} ${text === "1" ? "par" : "pares"}` : text;
}

export function perDayMath(id: TotalId, value: number, through: number): string | null {
  if (through <= 0) return null;
  const daily = ratio(value, through);
  return `${total(id, ratio(value))} ÷ ${days(through)} = ${id === "pairs" ? formatAverage(daily) : formatMoneyRatio(daily)} por dia`;
}

export function roasMath(revenueCents: number, adsCents: number): string | null {
  if (adsCents <= 0) return null;
  const share = revenueCents > 0 ? `; o Ads foi ${formatShare(ratio(adsCents, revenueCents))} do faturamento` : "";
  return `${formatMoney(revenueCents)} ÷ ${formatMoney(adsCents)} = ${show("roas", ratio(revenueCents, adsCents))}${share}`;
}

const perPair = (cents: number, pairs: number) =>
  pairs > 0
    ? `${formatMoney(cents)} ÷ ${total("pairs", ratio(pairs))} = ${formatMoneyRatio(ratio(cents, pairs))} por par`
    : null;
export const adsPerPairMath = (adsCents: number, pairs: number): string | null => perPair(adsCents, pairs);
export const ticketMath = (revenueCents: number, pairs: number): string | null => perPair(revenueCents, pairs);

export function projectionMath(id: TotalId, value: number, elapsed: number, monthDays: number): string | null {
  if (elapsed <= 0) return null;
  return `${total(id, ratio(value))} ÷ ${elapsed} × ${days(monthDays)} = ${total(id, ratio(BigInt(value) * BigInt(monthDays), elapsed))}`;
}

/** A variação a partir dos dois valores. Se eles não dão o percentual exibido, não há conta para mostrar. */
export function valueChangeMath(
  id: MetricId,
  now: MetricValue | null | undefined,
  before: MetricValue | null | undefined,
  change: Variation | null | undefined,
): string | null {
  if (!change?.available || !now?.defined || !before?.defined) return null;
  const check = computeVariation(now, before);
  if (!check.available || check.tenthsOfPercent !== change.tenthsOfPercent) return null;
  const base = show(id, before.value);
  return `(${show(id, now.value)} − ${base}) ÷ ${base} = ${formatVariation(change.tenthsOfPercent)}`;
}

const FIELD = { pairs: "pairsSold", revenue: "revenueCents", ads: "adsSpendCents" } as const;
const isTotal = (id: MetricId): id is TotalId => PROPORTIONAL_METRICS.includes(id);

/** Valor do mês anterior para uma razão ou média; `null` quando a divisão não existe. */
function previousRatio(id: MetricId, previous: MonthlyRecord, through: number | null): Ratio | null {
  const [num, den] =
    id === "roas"
      ? [previous.revenueCents, previous.adsSpendCents]
      : id === "adsPerPair"
        ? [previous.adsSpendCents, previous.pairsSold]
        : [previous.pairsSold, through ?? 0];
  return den > 0 ? ratio(num, den) : null;
}

/** De onde saiu a variação de um indicador do mês, com a redução aos mesmos dias quando há "≈". */
export function changeMath(view: MonthView, id: MetricId): string | null {
  const previous = view.previousRecord;
  if (!previous || !view.metrics) return null;
  const compare = (base: Ratio | null) =>
    valueChangeMath(id, view.metrics![id], base && exact(base), view.variations?.[id]);
  if (!isTotal(id)) return compare(previousRatio(id, previous, view.previousCutoff?.days ?? null));
  const whole = previous[FIELD[id]];
  if (view.comparison.kind === "full") return compare(ratio(whole));
  const { days: now, previousDays: before } = view.comparison;
  if (!now || !before) return null;
  const base = ratio(BigInt(whole) * BigInt(now), before);
  const change = compare(base);
  return change && `${total(id, ratio(whole))} ÷ ${before} × ${days(now)} = ${total(id, base)}; ${change}`;
}

/** O mesmo para somas do Consolidado: período parcial compara as médias por dia. */
export function totalsChangeMath(
  id: MetricId,
  current: Totals | null | undefined,
  previous: Totals | null | undefined,
  trend:
    { readonly changes: Readonly<Partial<Record<MetricId, Variation>>>; readonly estimate: boolean } | null | undefined,
): string | null {
  if (!current || !previous || !trend) return null;
  const daily = trend.estimate && isTotal(id);
  const key = !daily ? id : id === "revenue" ? "revenuePerDay" : id === "ads" ? "adsPerDay" : "avgPerDay";
  const math = valueChangeMath(
    daily && id === "pairs" ? "avgPerDay" : id,
    current.metrics[key],
    previous.metrics[key],
    trend.changes[id],
  );
  return math && (daily ? `Média por dia: ${math}` : math);
}

type BudgetNumbers = {
  readonly capSoFar: bigint;
  readonly spent: bigint;
  readonly projectedCap: bigint | null;
  readonly remainingMonth: bigint | null;
};

export function budgetMath({ capSoFar, spent, projectedCap, remainingMonth }: BudgetNumbers): string[] {
  const now =
    spent > capSoFar
      ? `Acima do teto: ${formatMoney(spent)} de Ads − ${formatMoney(capSoFar)} de teto = ${formatMoney(spent - capSoFar)}`
      : `Saldo: ${formatMoney(capSoFar)} de teto − ${formatMoney(spent)} de Ads = ${formatMoney(capSoFar - spent)}`;
  if (projectedCap === null || remainingMonth === null) return [now];
  return [
    now,
    spent > projectedCap
      ? `Ainda cabe: ${formatMoney(0)}, porque o Ads gasto (${formatMoney(spent)}) já passou do teto projetado (${formatMoney(projectedCap)})`
      : `Ainda cabe: ${formatMoney(projectedCap)} de teto projetado − ${formatMoney(spent)} de Ads = ${formatMoney(remainingMonth)}`,
  ];
}
