import { formatPeriodOption, parsePeriodKey, periodKey, type Period } from "../domain/period";
import type { PeriodGroup } from "../ui/periodOptions";

type Props = {
  id?: string;
  value: Period;
  groups: readonly PeriodGroup[];
  describedBy?: string | undefined;
  onChange: (period: Period) => void;
};

/** Mês/Ano agrupado por ano: o mesmo campo no formulário e na Visão geral. */
export function PeriodSelect({ id = "campo-periodo", value, groups, describedBy, onChange }: Props) {
  return (
    <>
      <label className="field-label" htmlFor={id}>
        Mês/Ano
      </label>
      <select
        id={id}
        className="control"
        aria-describedby={describedBy}
        value={periodKey(value)}
        onChange={event => {
          const period = parsePeriodKey(event.target.value);
          if (period) onChange(period);
        }}
      >
        {groups.map(group => (
          <optgroup key={group.year} label={String(group.year)}>
            {group.periods.map(period => (
              <option key={periodKey(period)} value={periodKey(period)}>
                {formatPeriodOption(period)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </>
  );
}
