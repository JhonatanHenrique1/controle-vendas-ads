import type { MetricValue, MonthMetrics } from "./metrics";
import { ratio } from "./ratio";

export const TICKET_HELP =
  "Ticket médio por par = faturamento ÷ pares vendidos. É receita média por par, não por pedido, e não mede margem ou lucro. No total, usa o faturamento e os pares somados.";

/** Valor em centavos por par. Ausência de pares não é um ticket igual a zero. */
export function ticketPerPair(pairs: number | bigint, revenueCents: number | bigint): MetricValue {
  return BigInt(pairs) > 0n
    ? { defined: true, value: ratio(revenueCents, pairs) }
    : { defined: false, reason: "noPairs" };
}

/** Recebe os totais exatos do mesmo recorte; nunca calcula média de tickets arredondados. */
export function ticketFromMetrics(
  metrics: Pick<MonthMetrics, "pairs" | "revenue"> | null | undefined,
): MetricValue | null {
  if (!metrics) return null;
  if (!metrics.pairs.defined) return metrics.pairs;
  if (!metrics.revenue.defined) return metrics.revenue;
  const pairs = metrics.pairs.value;
  const revenue = metrics.revenue.value;
  return pairs.num > 0n
    ? { defined: true, value: ratio(revenue.num * pairs.den, revenue.den * pairs.num) }
    : { defined: false, reason: "noPairs" };
}
