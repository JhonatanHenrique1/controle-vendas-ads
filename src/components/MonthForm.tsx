import { HelpNote } from "./HelpNote";
import type { FormEvent, RefObject } from "react";
import type { FieldName } from "../domain/input";
import { formatDayMonth, type Period } from "../domain/period";
import type { Draft, FieldErrors } from "../domain/monthDraft";
import type { PeriodGroup } from "../ui/periodOptions";
import { pasteColumn } from "../ui/pasteColumn";
import { AlertIcon, PlusIcon } from "./Icons";
import { PeriodSelect } from "./PeriodSelect";

type Props = {
  selected: Period;
  periodGroups: readonly PeriodGroup[];
  draft: Draft;
  errors: FieldErrors;
  isExisting: boolean;
  /** Mês em andamento: pede os totais até ontem (média e comparação ≈ usam esse intervalo). */
  hint: string | null;
  dirty: boolean;
  inputRefs: Readonly<Record<FieldName, RefObject<HTMLInputElement | null>>>;
  onPeriodChange: (period: Period) => void;
  onEdit: (field: FieldName, text: string) => void;
  onBlur: (field: FieldName) => void;
  onSubmit: () => void;
  onNewMonth: () => void;
  /** Mês em andamento: dia até o qual os totais valem (padrão ontem) e a data já salva. */
  cutoff?: { value: number; max: number; fullMonth?: boolean; month: number; saved: string | null } | null;
  onCutoffChange?: (day: number) => void;
  /** Mês encerrado salvo pela metade: grava os totais como do mês inteiro. */
  onFullMonth?: (() => void) | undefined;
};

const FIELDS: readonly {
  name: FieldName;
  id: string;
  label: string;
  inputMode: "numeric" | "decimal";
  placeholder: string;
}[] = [
  {
    name: "pairs",
    id: "campo-pares",
    label: "Total de Pares Vendidos",
    inputMode: "numeric",
    placeholder: "Ex.: 1.250",
  },
  {
    name: "revenue",
    id: "campo-faturamento",
    label: "Faturamento (R$)",
    inputMode: "decimal",
    placeholder: "Ex.: 81.250,00",
  },
  {
    name: "ads",
    id: "campo-ads",
    label: "Gasto em Ads (R$)",
    inputMode: "decimal",
    placeholder: "Ex.: 10.625,00",
  },
];

export function MonthForm(props: Props) {
  const { selected, periodGroups, draft, errors, isExisting, hint, dirty, inputRefs } = props;
  const hintId = hint ? "mes-andamento-dica" : undefined;
  const describedBy = [hintId, "formato-valores"].filter(Boolean).join(" ");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit();
  }

  return (
    <section className="panel" aria-labelledby="formulario-titulo">
      <div className="help-row">
        <h2 id="formulario-titulo" className="panel-title">
          Lançar Dados do Mês
        </h2>
        <HelpNote label="Formato dos valores" id="formato-valores">
          Cole valores em formato brasileiro, como R$ 81.250,00.
        </HelpNote>
      </div>
      <div className="form-mode">
        <span className={`badge ${isExisting ? "badge--editing" : "badge--current"}`}>
          {isExisting ? "Editando mês salvo" : "Novo lançamento"}
        </span>
        <button type="button" className="btn-link" onClick={props.onNewMonth}>
          <PlusIcon /> Novo mês
        </button>
      </div>
      <form className="month-form" data-unsaved={dirty} noValidate onSubmit={handleSubmit}>
        <div className="field">
          <PeriodSelect value={selected} groups={periodGroups} describedBy={hintId} onChange={props.onPeriodChange} />
          {hint && (
            <p id={hintId} className="form-hint">
              {hint}
            </p>
          )}
        </div>

        {props.cutoff && (
          <div className="field">
            <label className="field-label" htmlFor="campo-corte">
              Totais acumulados até
            </label>
            <select
              id="campo-corte"
              name="corte"
              className="control"
              aria-describedby="corte-dica"
              value={props.cutoff.value}
              onChange={event => props.onCutoffChange?.(Number(event.target.value))}
            >
              {props.cutoff.value > props.cutoff.max && (
                <option value={props.cutoff.value}>
                  {formatDayMonth({ day: props.cutoff.value, month: props.cutoff.month })} (data salva)
                </option>
              )}
              {Array.from({ length: props.cutoff.max }, (_, index) => props.cutoff!.max - index).map(day => (
                <option key={day} value={day}>
                  {formatDayMonth({ day, month: props.cutoff!.month })}
                  {day === props.cutoff!.max ? (props.cutoff!.fullMonth ? " (mês inteiro)" : " (ontem)") : ""}
                </option>
              ))}
            </select>
            <p id="corte-dica" className="form-hint">
              {props.cutoff.saved ? `${props.cutoff.saved} ` : ""}
              {props.cutoff.fullMonth
                ? "Ao atualizar com o fechamento, escolha o mês inteiro."
                : "Escolha o dia do último relatório que você tem: média, projeção e teto dividem por esses dias."}
            </p>
            {props.onFullMonth && props.cutoff.value < props.cutoff.max && (
              <button type="button" className="btn-secondary btn-compact" onClick={props.onFullMonth}>
                Estes totais já são do mês inteiro
              </button>
            )}
          </div>
        )}

        {FIELDS.map(field => {
          const error = errors[field.name];
          const errorId = `${field.id}-erro`;
          return (
            <div className="field" key={field.name}>
              <label className="field-label" htmlFor={field.id}>
                {field.label}
              </label>
              <input
                ref={inputRefs[field.name]}
                id={field.id}
                name={field.name}
                required
                className="control"
                type="text"
                inputMode={field.inputMode}
                autoComplete="off"
                spellCheck={false}
                placeholder={field.placeholder}
                value={draft[field.name]}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : describedBy}
                onChange={event => props.onEdit(field.name, event.target.value)}
                onPaste={pasteColumn(text => props.onEdit(field.name, text))}
                onBlur={() => props.onBlur(field.name)}
              />
              {/* Região sempre presente: o erro que aparece ao sair do campo também é lido. */}
              <div aria-live="polite">
                {error && (
                  <p id={errorId} className="field-error">
                    <AlertIcon />
                    {error}
                  </p>
                )}
              </div>
            </div>
          );
        })}

        <div className="form-actions">
          <button type="submit" className="btn-primary">
            {isExisting ? (
              "Atualizar Mês"
            ) : (
              <>
                <PlusIcon />
                Salvar Mês
              </>
            )}
          </button>
          {dirty && <p className="unsaved">Alterações não salvas</p>}
        </div>
      </form>
    </section>
  );
}
