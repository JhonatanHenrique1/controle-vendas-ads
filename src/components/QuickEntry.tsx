import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { cutoffForSave } from "../domain/cutoff";
import { checkEntry } from "../domain/entryCheck";
import type { FieldName } from "../domain/input";
import { marketplaceName, savedRecord, type MarketRecord, type Workspace } from "../domain/marketplace";
import {
  canonicalField,
  draftFromRecord,
  FIELD_ORDER,
  isDirty,
  validateDraft,
  type Draft,
  type FieldErrors,
} from "../domain/monthDraft";
import { listPendencies } from "../domain/pendencies";
import { daysInMonth, formatDayMonth, periodStatus, samePeriod, type CalendarDay, type Period } from "../domain/period";
import { pasteColumn } from "../ui/pasteColumn";
import { buildPeriodGroups } from "../ui/periodOptions";
import { liveRow, liveTotal } from "../ui/quickLive";
import { ActionNote } from "./ActionNote";
import { PeriodSelect } from "./PeriodSelect";

export type QuickSave = { readonly record: MarketRecord; readonly expected: MarketRecord | null };
type Props = {
  base: Workspace;
  clientId: string;
  period: Period;
  today: CalendarDay;
  /** Acabou de salvar: o foco vai para o próximo passo, não para o primeiro campo. */
  justSaved: boolean;
  onDirty: (dirty: boolean) => void;
  onNavigate: (clientId: string, period: Period) => void;
  /** `warnings`: o que parece erro de digitação, para perguntar antes de gravar. */
  onSave: (rows: readonly QuickSave[], warnings: readonly string[]) => void;
  onClose: () => void;
  /** Abre em Vendas e Ads o cadastro de marketplace do cliente. */
  onAddMarket?: (clientId: string) => void;
  /** Abre o mês na Visão geral do cliente. */
  onOpenMonth?: (clientId: string, period: Period) => void;
};

/** `keep`: nada vendeu desde a última data; só a data avança. */
type Row = {
  readonly id: string;
  readonly name: string;
  readonly saved: MarketRecord | null;
  readonly draft: Draft;
  readonly keep: boolean;
  readonly errors: FieldErrors;
};

const LABELS: Readonly<Record<FieldName, string>> = {
  pairs: "Pares vendidos",
  revenue: "Faturamento (R$)",
  ads: "Gasto em Ads (R$)",
};

/** Último dia que os totais podem ter: ontem no mês em andamento, o mês inteiro nos encerrados. */
function lastDay(period: Period, today: CalendarDay): number {
  const status = periodStatus(period, today);
  return status === "past" ? daysInMonth(period) : status === "current" ? today.day - 1 : 0;
}

/** Todos os marketplaces do cliente em uma tabela, com uma data e um botão de salvar. */
export function QuickEntry({
  base,
  clientId,
  period,
  today,
  justSaved,
  onDirty,
  onNavigate,
  onSave,
  onClose,
  onAddMarket = () => {},
  onOpenMonth = () => {},
}: Props) {
  const max = lastDay(period, today);
  const [day, setDay] = useState(max);
  const [focused, setFocused] = useState<string | null>(null);
  const [rows, setRows] = useState<readonly Row[]>(() =>
    base.marketplaces
      .filter(market => market.clientId === clientId && market.kind === "marketplace")
      .map(market => {
        const saved = savedRecord(base, clientId, market.id, period);
        return {
          id: market.id,
          name: marketplaceName(market),
          saved,
          draft: draftFromRecord(saved),
          keep: false,
          errors: {},
        };
      }),
  );
  const firstRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const total = useMemo(() => liveTotal(rows.map(row => row.draft)), [rows]);
  const typed = (row: Row) => isDirty({ draftSource: row.saved, draft: row.draft });
  const changed = rows.filter(row => row.keep || typed(row));
  const dirty = changed.length > 0;
  const clientName = base.clients.find(client => client.id === clientId)?.name ?? "";
  const legacy = base.marketplaces.some(
    market =>
      market.clientId === clientId &&
      market.kind === "legacy" &&
      savedRecord(base, clientId, market.id, period) !== null,
  );

  const next = useMemo(() => {
    const pending = listPendencies(base, today);
    const at = base.clients.findIndex(client => client.id === clientId);
    const others = [...base.clients.slice(at + 1), ...base.clients.slice(0, at)];
    return others.map(client => pending.find(item => item.client.id === client.id)).find(item => item !== undefined);
  }, [base, clientId, today]);

  useEffect(() => {
    (justSaved ? (nextRef.current ?? document.querySelector<HTMLElement>("main")) : firstRef.current)?.focus();
  }, [justSaved]);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const update = (id: string, change: (row: Row) => Partial<Row>) =>
    setRows(current => current.map(row => (row.id === id ? { ...row, ...change(row) } : row)));
  const edit = (id: string, field: FieldName, text: string) =>
    update(id, row => ({
      keep: false,
      draft: { ...row.draft, [field]: text },
      errors: { ...row.errors, [field]: undefined },
    }));

  /** Ao sair do campo: padroniza o valor ou mostra por que ele não foi entendido. */
  function leave(id: string, field: FieldName) {
    setFocused(null);
    update(id, row => {
      if (!row.draft[field].trim()) return {};
      const result = canonicalField(field, row.draft[field]);
      return "text" in result
        ? { draft: { ...row.draft, [field]: result.text }, errors: { ...row.errors, [field]: undefined } }
        : { errors: { ...row.errors, [field]: result.error } };
    });
  }

  function toRecord(row: Row): MarketRecord | null {
    const result = validateDraft(row.draft, period);
    if (!result.ok) return null;
    const throughDay = cutoffForSave(period, today, day, row.saved);
    return { ...result.record, clientId, marketplaceId: row.id, ...(throughDay === undefined ? {} : { throughDay }) };
  }
  function warningsOf(row: Row): string[] {
    const record = toRecord(row);
    return record
      ? checkEntry(
          record,
          row.saved,
          base.records.filter(r => r.clientId === clientId && r.marketplaceId === row.id),
          today,
        )
      : [];
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!dirty) return;
    const checked = rows.map(row => {
      const result = row.keep || typed(row) ? validateDraft(row.draft, period) : null;
      return result && !result.ok ? { ...row, errors: result.errors } : row;
    });
    const broken = checked.find(row => Object.values(row.errors).some(Boolean));
    if (broken) {
      setRows(checked);
      const field = FIELD_ORDER.find(name => broken.errors[name])!;
      formRef.current?.querySelector<HTMLInputElement>(`[data-campo="${broken.id}/${field}"]`)?.focus();
      return;
    }
    onSave(
      changed.map(row => ({ record: toRecord(row)!, expected: row.saved })),
      changed.flatMap(row => warningsOf(row).map(text => `${row.name}: ${text}`)),
    );
  }

  return (
    <div className="page">
      <header className="home-header">
        <div>
          <h1 className="page-title">Lançamento rápido</h1>
          <p className="home-note">Digite os totais acumulados do mês. O que você não mudar continua como está.</p>
        </div>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Voltar ao mensal
        </button>
      </header>
      <main className="panel quick" tabIndex={-1} aria-label={`Lançamento rápido de ${clientName}`}>
        <div className="quick-filters">
          <div>
            <label className="field-label" htmlFor="rapido-cliente">
              Cliente
            </label>
            <select
              id="rapido-cliente"
              className="control"
              value={clientId}
              onChange={event => onNavigate(event.target.value, period)}
            >
              {base.clients.map(client => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <PeriodSelect
              id="rapido-periodo"
              value={period}
              groups={buildPeriodGroups(base.records, period, today)}
              onChange={month => !samePeriod(month, period) && onNavigate(clientId, month)}
            />
          </div>
          {max > 0 && (
            <div>
              <label className="field-label" htmlFor="rapido-data">
                Totais até
              </label>
              <select
                id="rapido-data"
                className="control"
                value={day}
                onChange={event => setDay(Number(event.target.value))}
              >
                {Array.from({ length: max }, (_, index) => max - index).map(value => (
                  <option key={value} value={value}>
                    {formatDayMonth({ day: value, month: period.month })}
                    {value === max ? (periodStatus(period, today) === "past" ? " (mês inteiro)" : " (ontem)") : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {legacy ? (
          <ActionNote
            className="quick-empty"
            actions={[{ label: "Abrir o mês para detalhar", run: () => onOpenMonth(clientId, period) }]}
          >
            Este mês está salvo em um total único, sem separar os marketplaces. Na Visão geral, use{" "}
            <strong>Detalhar mês</strong> antes.
          </ActionNote>
        ) : rows.length === 0 ? (
          <ActionNote
            className="quick-empty"
            actions={[{ label: "Cadastrar marketplace", run: () => onAddMarket(clientId) }]}
          >
            Este cliente ainda não tem marketplaces.
          </ActionNote>
        ) : (
          <form ref={formRef} data-unsaved={dirty} noValidate onSubmit={submit}>
            {rows.map((row, index) => {
              const live = liveRow(row.draft);
              const warnings = focused === row.id || !changed.includes(row) ? [] : warningsOf(row);
              return (
                <fieldset key={row.id} className="quick-row" data-changed={changed.includes(row) || undefined}>
                  <legend className="sr-only">{row.name}</legend>
                  <div className="quick-row__name">
                    <strong aria-hidden="true" title={row.name}>
                      {row.name}
                    </strong>
                    <span className="home-note">{savedText(row.saved, period)}</span>
                  </div>
                  {FIELD_ORDER.map(field => {
                    const id = `rapido-${index}-${field}`;
                    const error = row.errors[field];
                    return (
                      <div key={field} className="quick-field">
                        <label className="field-label" htmlFor={id}>
                          {LABELS[field]}
                        </label>
                        <input
                          ref={index === 0 && field === "pairs" ? firstRef : undefined}
                          id={id}
                          data-campo={`${row.id}/${field}`}
                          className="control"
                          inputMode={field === "pairs" ? "numeric" : "decimal"}
                          autoComplete="off"
                          value={row.draft[field]}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${id}-erro` : undefined}
                          onFocus={event => {
                            setFocused(row.id);
                            event.target.select();
                          }}
                          onChange={event => edit(row.id, field, event.target.value)}
                          onPaste={pasteColumn(text => edit(row.id, field, text))}
                          onBlur={() => leave(row.id, field)}
                        />
                        {error && (
                          <p id={`${id}-erro`} className="field-error">
                            {error}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  <div className="quick-row__side">
                    <span className="home-note">{live.ticket}</span>
                    <span className="home-note quick-live">{live.adsPerPair}</span>
                    <span className="home-note quick-live">{live.adsShare}</span>
                    {row.saved?.throughDay !== undefined && row.saved.throughDay < day && !typed(row) && (
                      <button
                        type="button"
                        className="btn-link"
                        aria-pressed={row.keep}
                        onClick={() => update(row.id, r => ({ keep: !r.keep }))}
                      >
                        {row.keep ? "Desfazer" : `Sem venda nova até ${formatDayMonth({ day, month: period.month })}`}
                      </button>
                    )}
                  </div>
                  {warnings.length > 0 && <p className="quick-warning">Confira: {warnings.join(" ")}</p>}
                </fieldset>
              );
            })}
            {rows.length > 1 && (
              <div className="quick-row quick-total" role="group" aria-label="Total do cliente" aria-live="polite">
                <div className="quick-row__name">
                  <strong>Total do cliente</strong>
                  <span className="home-note">
                    {total.skipped > 0
                      ? `Sem ${total.skipped === 1 ? "1 canal" : `${total.skipped} canais`} com valor a corrigir`
                      : "Com o que está na tela"}
                  </span>
                </div>
                <output className="quick-total__value">{total.pairs}</output>
                <output className="quick-total__value">{total.revenue}</output>
                <output className="quick-total__value">{total.ads}</output>
                <div className="quick-row__side">
                  <span className="home-note">{total.row.ticket}</span>
                  <span className="home-note quick-live">{total.row.adsPerPair}</span>
                  <span className="home-note quick-live">{total.row.adsShare}</span>
                </div>
              </div>
            )}
            <div className="quick-actions">
              <button type="submit" className="btn-primary" disabled={!dirty}>
                {dirty
                  ? `Salvar ${changed.length} ${changed.length === 1 ? "lançamento" : "lançamentos"}`
                  : "Nada para salvar"}
              </button>
              {next && (
                <button
                  ref={nextRef}
                  type="button"
                  className="btn-secondary"
                  onClick={() => onNavigate(next.client.id, next.period)}
                >
                  Próximo pendente: {next.client.name}
                </button>
              )}
            </div>
          </form>
        )}
      </main>
    </div>
  );
}

function savedText(saved: MarketRecord | null, period: Period): string {
  if (!saved) return "Sem lançamento";
  return saved.throughDay === undefined
    ? "Salvo"
    : `Salvo até ${formatDayMonth({ day: saved.throughDay, month: period.month })}`;
}
