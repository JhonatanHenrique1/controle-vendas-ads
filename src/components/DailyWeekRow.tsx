import { formatWeekDay, isIsoDay, weekdayLabel, type DailyRecord } from "../domain/weekly";
import { pasteColumn } from "../ui/pasteColumn";
import { DRAFT_FIELDS, type DraftField, type DraftRow } from "../ui/weekDraft";
import { TrashIcon } from "./Icons";

type Props = {
  row: DraftRow;
  saved: DailyRecord | undefined;
  /** Erros da semana inteira, por "dia/campo". */
  errors: Record<string, string>;
  busy: boolean;
  onType: (date: string, field: DraftField, text: string) => void;
  onLeave: (date: string, field: DraftField, text: string) => void;
  onRemove: (saved: DailyRecord) => void;
};

/** Um dia da semana no editor: os três campos e, se já foi salvo, o botão de excluir. */
export function DailyWeekRow({ row, saved, errors, busy, onType, onLeave, onRemove }: Props) {
  return (
    <tr>
      <th scope="row">
        <strong>{weekdayLabel(row.date)}</strong>
        <span>{formatWeekDay(row.date)}</span>
        {saved && <small>Salvo</small>}
      </th>
      {DRAFT_FIELDS.map(({ id, label }) => {
        const key = `${row.date}/${id}`,
          error = errors[key],
          inputId = `dia-${row.date}-${id}`;
        return (
          <td key={id}>
            <label className="sr-only" htmlFor={inputId}>
              {label} em {formatWeekDay(row.date)}
            </label>
            <input
              id={inputId}
              type="text"
              className="control"
              inputMode={id === "pairs" ? "numeric" : "decimal"}
              autoComplete="off"
              disabled={busy || !isIsoDay(row.date)}
              placeholder="Não informado"
              value={row[id]}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${inputId}-erro` : undefined}
              onChange={e => onType(row.date, id, e.target.value)}
              onPaste={pasteColumn(text => onType(row.date, id, text))}
              onBlur={() => onLeave(row.date, id, row[id])}
            />
            {error && (
              <p className="field-error" id={`${inputId}-erro`}>
                {error}
              </p>
            )}
          </td>
        );
      })}
      <td>
        {saved && (
          <button
            type="button"
            className="icon-button icon-button--danger"
            aria-label={`Excluir dia ${formatWeekDay(row.date)}`}
            disabled={busy}
            onClick={() => onRemove(saved)}
          >
            <TrashIcon />
          </button>
        )}
      </td>
    </tr>
  );
}
