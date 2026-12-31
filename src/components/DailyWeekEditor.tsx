import { useEffect, useRef, useState, type FormEvent } from "react";
import { dailySignature, formatWeekDay, type DailyRecord } from "../domain/weekly";
import type { WorkspaceResult } from "../storage/workspaceFormat";
import {
  DRAFT_FIELDS,
  draftIsDirty,
  makeDraft,
  mustReload,
  readDraft,
  withFormattedField,
  type DraftField,
} from "../ui/weekDraft";
import { ConfirmDialog } from "./ConfirmDialog";
import { DailyWeekRow } from "./DailyWeekRow";

type Props = {
  start: string;
  clientId: string;
  marketplaceId: string;
  marketplaceName: string;
  source: DailyRecord[];
  onSave: (rows: DailyRecord[], signature: string) => WorkspaceResult;
  onDelete: (row: DailyRecord) => Promise<WorkspaceResult>;
  onDirty: (dirty: boolean) => void;
};

export function DailyWeekEditor({
  start,
  source,
  clientId,
  marketplaceId,
  marketplaceName,
  onSave,
  onDelete,
  onDirty,
}: Props) {
  const [loaded, setLoaded] = useState(source);
  const [draft, setDraft] = useState(() => makeDraft(start, source));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [removing, setRemoving] = useState<DailyRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const dirty = draftIsDirty(start, draft, loaded);
  useEffect(() => {
    if (!mustReload(dirty, loaded, source)) return;
    setLoaded(source);
    setDraft(makeDraft(start, source));
  }, [dirty, start, source]);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  function typeField(date: string, field: DraftField, text: string) {
    setDraft(old => old.map(d => (d.date === date ? { ...d, [field]: text } : d)));
    setErrors(old => ({ ...old, [`${date}/${field}`]: "" }));
    setMessage(null);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const { issues, rows } = readDraft(draft, loaded, clientId, marketplaceId);
    setErrors(issues);
    setMessage(null);
    if (Object.keys(issues).length) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const result = onSave(rows, dailySignature(loaded));
    if (!result.ok) {
      setMessage({ error: true, text: result.reason });
      return;
    }
    setLoaded(rows);
    setDraft(makeDraft(start, rows));
    setMessage({ error: false, text: "Semana salva. O resumo e o relatório usam estes valores." });
  }
  function remove(row: DailyRecord) {
    setBusy(true);
    void onDelete(row)
      .then(result => {
        if (!result.ok) {
          setMessage({ error: true, text: result.reason });
          return;
        }
        const remaining = source.filter(r => r.date !== row.date);
        setLoaded(remaining);
        setDraft(makeDraft(start, remaining));
        setErrors({});
        setMessage(null);
      })
      .finally(() => setBusy(false));
  }
  return (
    <section className="panel weekly-editor" aria-labelledby="diarios-titulo">
      <div className="weekly-section-heading">
        <div>
          <h2 id="diarios-titulo" className="panel-title">
            Lançar por dia · {marketplaceName}
          </h2>
          <p className="form-hint">Preencha os três totais de cada dia. Use zero para um dia sem vendas ou sem Ads.</p>
        </div>
        {dirty && <p className="unsaved">Alterações não salvas</p>}
      </div>
      <form ref={form} data-unsaved={dirty} onSubmit={submit} noValidate>
        <div
          className="weekly-table-wrap"
          role="region"
          aria-label="Formulário de lançamentos diários com rolagem horizontal"
          tabIndex={0}
        >
          <table className="weekly-input-table">
            <thead>
              <tr>
                <th scope="col">Dia da semana</th>
                {DRAFT_FIELDS.map(f => (
                  <th key={f.id} scope="col">
                    {f.label}
                  </th>
                ))}
                <th scope="col">
                  <span className="sr-only">Excluir dia salvo</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {draft.map(row => (
                <DailyWeekRow
                  key={row.date}
                  row={row}
                  saved={loaded.find(r => r.date === row.date)}
                  errors={errors}
                  busy={busy}
                  onType={typeField}
                  onLeave={(date, field, text) => setDraft(old => withFormattedField(old, date, field, text))}
                  onRemove={setRemoving}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="weekly-save">
          <button type="submit" className="btn-primary" disabled={busy}>
            Salvar semana
          </button>
        </div>
        <div role="alert" aria-atomic="true">
          {message?.error && <p className="field-error">{message.text}</p>}
          {Object.values(errors).some(Boolean) && (
            <p className="field-error">Confira os campos indicados. Todos os valores do dia precisam ser válidos.</p>
          )}
        </div>
        <div role="status" aria-atomic="true">
          {message && !message.error && <p className="weekly-saved">{message.text}</p>}
        </div>
      </form>
      <ConfirmDialog
        open={removing !== null}
        title="Excluir lançamento diário?"
        description={
          removing
            ? `${formatWeekDay(removing.date)} de ${marketplaceName} será excluído. Uma cópia anterior será preservada.${dirty ? " As alterações não salvas desta semana serão descartadas." : ""}`
            : ""
        }
        cancelLabel="Cancelar"
        confirmLabel="Excluir dia"
        danger
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const row = removing;
          setRemoving(null);
          if (row) remove(row);
        }}
      />
    </section>
  );
}
