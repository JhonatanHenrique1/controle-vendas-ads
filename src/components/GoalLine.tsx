import { useId, useRef, useState, type FormEvent } from "react";
import { formatMoney, formatMoneyInput, formatShare } from "../domain/format";
import { goalProgress, previousGoal } from "../domain/goal";
import { inputErrorMessage } from "../domain/input";
import type { Workspace } from "../domain/marketplace";
import { parseField } from "../domain/monthDraft";
import { formatPeriodSentence, type CalendarDay, type Period } from "../domain/period";
import { ratio } from "../domain/ratio";
import { describeGoal, describePace } from "../ui/goalText";
import { projectionMath } from "../ui/realMath";

type Props = {
  base: Workspace;
  clientId: string;
  clientName: string;
  period: Period;
  today: CalendarDay;
  /** `null` remove a meta. Devolve se gravou. */
  onGoal: (clientId: string, period: Period, cents: number | null) => boolean;
};

/** Meta de faturamento do mês: quanto já foi, se o ritmo chega e quanto falta por dia. */
export function GoalLine({ base, clientId, clientName, period, today, onGoal }: Props) {
  const id = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const goal = goalProgress(base, clientId, period, today);

  function open() {
    const start = goal?.goalCents ?? previousGoal(base, clientId, period);
    setDraft(start === null ? "" : formatMoneyInput(start));
    setError("");
  }
  function close() {
    setDraft(null);
    requestAnimationFrame(() => opener.current?.focus());
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseField("revenue", draft!);
    if (!parsed.ok) setError(inputErrorMessage("revenue", parsed.error));
    else if (parsed.value === 0) setError("Informe um valor maior que zero.");
    else if (onGoal(clientId, period, parsed.value)) close();
  }

  if (draft !== null)
    return (
      <form className="goal" noValidate onSubmit={submit} onKeyDown={event => event.key === "Escape" && close()}>
        <label className="field-label" htmlFor={id}>
          Meta de faturamento em {formatPeriodSentence(period)} (R$)
        </label>
        <div className="goal__edit">
          <input
            id={id}
            className="control"
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            value={draft}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-erro` : undefined}
            onFocus={event => event.target.select()}
            onChange={event => {
              setDraft(event.target.value);
              setError("");
            }}
          />
          <button type="submit" className="btn-primary btn-compact">
            Salvar meta
          </button>
          <button type="button" className="btn-secondary btn-compact" onClick={close}>
            Cancelar
          </button>
          {goal && (
            <button type="button" className="btn-link" onClick={() => onGoal(clientId, period, null) && close()}>
              Remover
            </button>
          )}
        </div>
        {error && (
          <p id={`${id}-erro`} className="field-error">
            {error}
          </p>
        )}
      </form>
    );

  if (!goal)
    return (
      <button
        ref={opener}
        type="button"
        className="btn-link"
        aria-label={`Definir meta do mês de ${clientName}`}
        onClick={open}
      >
        Definir meta do mês
      </button>
    );

  const pace = describePace(goal);
  return (
    <div className="goal" data-state={goal.state} data-pace={goal.pace ?? undefined}>
      <p className="goal__title">
        <span>
          Meta {formatMoney(goal.goalCents)}: <strong>{formatShare(ratio(goal.revenueCents, goal.goalCents))}</strong>
        </span>
        <button
          ref={opener}
          type="button"
          className="btn-link"
          aria-label={`Alterar meta de ${clientName}`}
          onClick={open}
        >
          Alterar
        </button>
      </p>
      <div className="goal__track" aria-hidden="true">
        <span style={{ width: `${Math.min(100, (goal.revenueCents / goal.goalCents) * 100)}%` }} />
        {goal.elapsed && (
          <i
            className="goal__pace"
            style={{ left: `${(Number(goal.elapsed.num) / Number(goal.elapsed.den)) * 100}%` }}
            title={pace ?? undefined}
          />
        )}
      </div>
      <p
        className="home-note"
        title={
          goal.elapsed
            ? (projectionMath("revenue", goal.revenueCents, Number(goal.elapsed.num), Number(goal.elapsed.den)) ??
              undefined)
            : undefined
        }
      >
        {pace && <span className="goal__pace-text">Marcador: {pace}. </span>}
        {describeGoal(goal)}
      </p>
    </div>
  );
}
