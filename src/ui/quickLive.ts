import { EMPTY_VALUE, formatMetric, formatMoney, formatPairs, formatShare } from "../domain/format";
import { parseField, type Draft } from "../domain/monthDraft";
import { ratio } from "../domain/ratio";
import { ticketPerPair } from "../domain/ticket";

export type LiveRow = { readonly ticket: string; readonly adsPerPair: string; readonly adsShare: string };

function texts(pairs: bigint | null, revenue: bigint | null, ads: bigint | null): LiveRow {
  const perPair = (cents: bigint | null) =>
    pairs !== null && cents !== null ? formatMetric("adsPerPair", ticketPerPair(pairs, cents)) : EMPTY_VALUE;
  const share = revenue !== null && ads !== null && revenue > 0n ? formatShare(ratio(ads, revenue)) : EMPTY_VALUE;
  return {
    ticket: `${perPair(revenue)} por par`,
    adsPerPair: `Ads ${perPair(ads)} por par`,
    adsShare: `Ads ${share} do faturamento`,
  };
}

const read = (field: "pairs" | "revenue" | "ads", text: string): bigint | null => {
  const parsed = parseField(field, text);
  return parsed.ok ? BigInt(parsed.value) : null;
};

/** Contas do que está digitado numa linha: aparecem na hora, antes de salvar. */
export function liveRow(draft: Draft): LiveRow {
  return texts(read("pairs", draft.pairs), read("revenue", draft.revenue), read("ads", draft.ads));
}

export type LiveTotal = {
  readonly pairs: string;
  readonly revenue: string;
  readonly ads: string;
  readonly row: LiveRow;
  readonly skipped: number;
};

/**
 * Total do cliente com o que está na tela. Campo vazio conta como zero; linha com valor
 * ilegível fica inteira de fora, para o total não misturar pares de um canal com faturamento de outro.
 */
export function liveTotal(drafts: readonly Draft[]): LiveTotal {
  let pairs = 0n,
    revenue = 0n,
    ads = 0n,
    skipped = 0;
  for (const draft of drafts) {
    const values = (["pairs", "revenue", "ads"] as const).map(field =>
      draft[field].trim() ? read(field, draft[field]) : 0n,
    );
    if (values.some(value => value === null)) {
      skipped++;
      continue;
    }
    pairs += values[0]!;
    revenue += values[1]!;
    ads += values[2]!;
  }
  return {
    pairs: formatPairs(pairs),
    revenue: formatMoney(revenue),
    ads: formatMoney(ads),
    row: texts(pairs, revenue, ads),
    skipped,
  };
}
