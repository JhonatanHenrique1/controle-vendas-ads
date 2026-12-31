import { formatMoneyInput, formatPairs } from "./format";
import { inputErrorMessage, parseMoneyInput, parsePairsInput, type FieldName, type ParseResult } from "./input";
import { MAX_YEAR, MIN_YEAR, periodKey, type Period } from "./period";
import type { MonthlyRecord } from "./record";

/** O que está escrito nos três campos do mês, ainda sem virar número. */
export type Draft = Readonly<Record<FieldName, string>>;
export type FieldErrors = Readonly<Partial<Record<FieldName, string>>>;

export const FIELD_ORDER: readonly FieldName[] = ["pairs", "revenue", "ads"];
const EMPTY_DRAFT: Draft = { pairs: "", revenue: "", ads: "" };

export const parseField = (field: FieldName, text: string): ParseResult =>
  (field === "pairs" ? parsePairsInput : parseMoneyInput)(text);
export const formatField = (field: FieldName, value: number): string =>
  field === "pairs" ? formatPairs(value) : formatMoneyInput(value);

function recordValue(record: MonthlyRecord, field: FieldName): number {
  return field === "pairs" ? record.pairsSold : field === "revenue" ? record.revenueCents : record.adsSpendCents;
}

export function draftFromRecord(record: MonthlyRecord | null): Draft {
  return record === null
    ? EMPTY_DRAFT
    : {
        pairs: formatField("pairs", record.pairsSold),
        revenue: formatField("revenue", record.revenueCents),
        ads: formatField("ads", record.adsSpendCents),
      };
}

/** Texto padronizado do campo ao sair dele, ou o motivo de não ter sido entendido. */
export function canonicalField(field: FieldName, text: string): { text: string } | { error: string } {
  const parsed = parseField(field, text);
  return parsed.ok ? { text: formatField(field, parsed.value) } : { error: inputErrorMessage(field, parsed.error) };
}

export function validateDraft(
  draft: Draft,
  period: Period,
): { ok: true; record: MonthlyRecord } | { ok: false; errors: FieldErrors } {
  const pairs = parseField("pairs", draft.pairs),
    revenue = parseField("revenue", draft.revenue),
    ads = parseField("ads", draft.ads);
  if (pairs.ok && revenue.ok && ads.ok) {
    return {
      ok: true,
      record: {
        year: period.year,
        month: period.month,
        pairsSold: pairs.value,
        revenueCents: revenue.value,
        adsSpendCents: ads.value,
      },
    };
  }
  const errors: Partial<Record<FieldName, string>> = {};
  if (!pairs.ok) errors.pairs = inputErrorMessage("pairs", pairs.error);
  if (!revenue.ok) errors.revenue = inputErrorMessage("revenue", revenue.error);
  if (!ads.ok) errors.ads = inputErrorMessage("ads", ads.error);
  return { ok: false, errors };
}

/** `draftSource` é o lançamento de onde o rascunho saiu: outra janela não o redefine como salvo. */
export function isDirty({ draftSource, draft }: { draftSource: MonthlyRecord | null; draft: Draft }): boolean {
  return FIELD_ORDER.some(field => {
    if (draftSource === null) return draft[field].trim() !== "";
    const parsed = parseField(field, draft[field]);
    return !parsed.ok || parsed.value !== recordValue(draftSource, field);
  });
}

/** Próximo mês livre; no limite do calendário busca para trás sem gerar anos inválidos. */
export function nextEmptyPeriod(records: readonly MonthlyRecord[], selected: Period): Period | null {
  const used = new Set(records.map(periodKey));
  const start = selected.year * 12 + selected.month - 1;
  const last = MAX_YEAR * 12 + 11,
    first = MIN_YEAR * 12;
  for (let value = start + 1; value <= last; value++) {
    const period = { year: Math.floor(value / 12), month: (value % 12) + 1 };
    if (!used.has(periodKey(period))) return period;
  }
  for (let value = start - 1; value >= first; value--) {
    const period = { year: Math.floor(value / 12), month: (value % 12) + 1 };
    if (!used.has(periodKey(period))) return period;
  }
  return null;
}
