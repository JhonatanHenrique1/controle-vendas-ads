import { formatMoneyInput, formatPairs } from "../domain/format";
import { inputErrorMessage, parseMoneyInput, parsePairsInput } from "../domain/input";
import { dailySignature, weekDates, type DailyRecord } from "../domain/weekly";

export type DraftRow = { date: string; pairs: string; revenue: string; ads: string };
export type DraftField = "pairs" | "revenue" | "ads";
export const DRAFT_FIELDS: { id: DraftField; label: string }[] = [
  { id: "pairs", label: "Pares vendidos" },
  { id: "revenue", label: "Faturamento (R$)" },
  { id: "ads", label: "Gasto em Ads (R$)" },
];
export const makeDraft = (start: string, rows: readonly DailyRecord[]): DraftRow[] =>
  weekDates(start).map(date => {
    const row = rows.find(r => r.date === date);
    return {
      date,
      pairs: row ? formatPairs(row.pairsSold) : "",
      revenue: row ? formatMoneyInput(row.revenueCents) : "",
      ads: row ? formatMoneyInput(row.adsSpendCents) : "",
    };
  });
const parseField = (field: DraftField, text: string) => (field === "pairs" ? parsePairsInput : parseMoneyInput)(text);
const canonical = (draft: DraftRow[]) =>
  JSON.stringify(
    draft.map(r => [
      r.date,
      ...DRAFT_FIELDS.map(({ id }) => {
        const parsed = parseField(id, r[id]);
        return parsed.ok ? parsed.value : r[id].trim();
      }),
    ]),
  );
/** Há alteração a salvar? Compara os valores, não a escrita: "1250" é igual a "1.250,00". */
export const draftIsDirty = (start: string, draft: DraftRow[], loaded: readonly DailyRecord[]) =>
  canonical(draft) !== canonical(makeDraft(start, loaded));
/**
 * Reler só quando o que está salvo mudou. Sem essa segunda condição, um texto que passasse pelo
 * valor salvo no meio da digitação ("1250" a caminho de "12500") era trocado por "1.250,00".
 */
export const mustReload = (dirty: boolean, loaded: readonly DailyRecord[], source: readonly DailyRecord[]) =>
  !dirty && dailySignature(loaded) !== dailySignature(source);

/** Campo do rascunho no formato de leitura; o texto inválido fica como foi digitado. */
export const withFormattedField = (draft: DraftRow[], date: string, field: DraftField, text: string): DraftRow[] => {
  const parsed = parseField(field, text);
  if (!parsed.ok) return draft;
  const formatted = field === "pairs" ? formatPairs(parsed.value) : formatMoneyInput(parsed.value);
  return draft.map(d => (d.date === date ? { ...d, [field]: formatted } : d));
};

/** Lançamentos prontos para salvar e os erros por "dia/campo". Dia vazio que nunca foi salvo fica de fora. */
export function readDraft(draft: DraftRow[], loaded: readonly DailyRecord[], clientId: string, marketplaceId: string) {
  const issues: Record<string, string> = {},
    rows: DailyRecord[] = [];
  for (const row of draft) {
    const saved = loaded.some(r => r.date === row.date);
    if (!row.pairs.trim() && !row.revenue.trim() && !row.ads.trim() && !saved) continue;
    const pairs = parsePairsInput(row.pairs),
      revenue = parseMoneyInput(row.revenue),
      ads = parseMoneyInput(row.ads);
    for (const [field, parsed] of [
      ["pairs", pairs],
      ["revenue", revenue],
      ["ads", ads],
    ] as const)
      if (!parsed.ok) issues[`${row.date}/${field}`] = inputErrorMessage(field, parsed.error);
    if (pairs.ok && revenue.ok && ads.ok)
      rows.push({
        clientId,
        marketplaceId,
        date: row.date,
        pairsSold: pairs.value,
        revenueCents: revenue.value,
        adsSpendCents: ads.value,
      });
  }
  return { issues, rows };
}
