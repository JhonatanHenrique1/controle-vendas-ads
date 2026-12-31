import { useCallback, useState } from "react";
import { cutoffChoices } from "../domain/cutoff";
import type { FieldName } from "../domain/input";
import type { MarketRecord } from "../domain/marketplace";
import { canonicalField, draftFromRecord, isDirty, type Draft, type FieldErrors } from "../domain/monthDraft";
import type { CalendarDay, Period } from "../domain/period";

/** O formulário do mês: o que está digitado, o lançamento de onde saiu e a data de corte escolhida. */
export function useMonthDraft(initial: MarketRecord | null, period: Period, today: CalendarDay, general: boolean) {
  const [source, setSource] = useState<MarketRecord | null>(initial);
  const [draft, setDraft] = useState<Draft>(() => draftFromRecord(initial));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [cutoff, setCutoff] = useState<number | null>(null);

  const choices = general ? null : cutoffChoices(period, today, source);
  const defaultCutoff = source?.throughDay ?? choices?.max;
  const cutoffChanged = cutoff !== null && choices !== null && cutoff !== defaultCutoff;

  /** Recomeça a partir de um lançamento salvo (ou vazio). */
  const open = useCallback((record: MarketRecord | null) => {
    setSource(record);
    setDraft(draftFromRecord(record));
    setErrors({});
    setCutoff(null);
  }, []);

  function edit(field: FieldName, text: string) {
    setDraft({ ...draft, [field]: text });
    setErrors({ ...errors, [field]: undefined });
  }

  /** Ao sair do campo: padroniza o valor ou mostra por que ele não foi entendido. */
  function leave(field: FieldName) {
    const result = canonicalField(field, draft[field]);
    if ("text" in result) {
      setDraft({ ...draft, [field]: result.text });
      setErrors({ ...errors, [field]: undefined });
    } else if (draft[field].trim() || errors[field]) setErrors({ ...errors, [field]: result.error });
  }

  return {
    source,
    draft,
    errors,
    cutoff,
    choices,
    defaultCutoff,
    dirty: !general && (isDirty({ draftSource: source, draft }) || cutoffChanged),
    open,
    edit,
    leave,
    setErrors,
    setCutoff,
  };
}
