import { ratio, type Ratio } from "./ratio";
import { barValue, lineValue, type TrendBar, type TrendMonth } from "./trend";

export type HighlightId = "topRevenue" | "lowRevenue" | "bestAds" | "worstAds";
export type Highlight = { readonly id: HighlightId; readonly month: TrendMonth; readonly value: Ratio };

/** O mês de maior (`sign` 1) ou menor (`sign` -1) valor; no empate, o mais recente. */
function extreme(months: readonly TrendMonth[], valueOf: (month: TrendMonth) => Ratio | null, sign: 1 | -1) {
  let found: { month: TrendMonth; value: Ratio } | null = null;
  for (const month of months) {
    const value = valueOf(month);
    if (value === null) continue;
    const ahead = found === null ? 1n : (value.num * found.value.den - found.value.num * value.den) * BigInt(sign);
    if (ahead >= 0n) found = { month, value };
  }
  return found;
}

/**
 * Recordes dos meses mostrados. Faturamento usa só meses encerrados com venda; um mês lançado só em
 * parte pode ser o maior, mas não o menor. O mês em andamento concorre em Ads por par, que não depende
 * de quantos dias passaram. Mês sem gasto em Ads fica fora de Ads por par. Com um mês só não há recorde.
 */
export function trendHighlights(months: readonly TrendMonth[]): Highlight[] {
  const revenue = (month: TrendMonth) => barValue(month, "revenue");
  const perPair = (month: TrendMonth) => lineValue(month, "perPair");
  const sold = months.filter(month => !month.partial && month.revenueCents > 0);
  const advertised = months.filter(month => month.adsCents > 0 && month.pairs > 0);
  const found = [
    { id: "topRevenue", from: sold, of: extreme(sold, revenue, 1) },
    {
      id: "lowRevenue",
      from: sold,
      of: extreme(
        sold.filter(month => !month.incomplete),
        revenue,
        -1,
      ),
    },
    { id: "bestAds", from: advertised, of: extreme(advertised, perPair, -1) },
    { id: "worstAds", from: advertised, of: extreme(advertised, perPair, 1) },
  ] as const;
  return found.flatMap(({ id, from, of }) => (from.length > 1 && of ? [{ id, ...of }] : []));
}

/** Média das barras nos meses encerrados com lançamento. O ticket sai dos totais, não da média dos tickets. */
export function barsAverage(
  months: readonly TrendMonth[],
  bar: TrendBar,
): { readonly value: Ratio; readonly months: number } | null {
  const closed = months.filter(month => !month.missing && !month.partial);
  if (closed.length < 2) return null;
  const sum = (pick: (month: TrendMonth) => number) => closed.reduce((total, month) => total + BigInt(pick(month)), 0n);
  if (bar === "ticket") {
    const pairs = sum(month => month.pairs);
    return pairs > 0n
      ? {
          value: ratio(
            sum(month => month.revenueCents),
            pairs,
          ),
          months: closed.length,
        }
      : null;
  }
  const total = sum(month => (bar === "revenue" ? month.revenueCents : bar === "pairs" ? month.pairs : month.adsCents));
  return { value: ratio(total, closed.length), months: closed.length };
}
