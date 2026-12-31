import { GENERAL, type Workspace } from "../domain/marketplace";
import { isIsoDay, shiftDay, weekLabel, weekStart } from "../domain/weekly";
import { WeekDayField } from "./WeekDayField";

type Props = {
  clients: Workspace["clients"];
  markets: Workspace["marketplaces"];
  clientId: string;
  scope: string;
  day: string;
  today: string;
  onClient: (clientId: string) => void;
  onScope: (scope: string) => void;
  onWeek: (day: string) => void;
};

export function WeeklyToolbar({ clients, markets, clientId, scope, day, today, onClient, onScope, onWeek }: Props) {
  const start = weekStart(day);
  const currentWeek = weekStart(today);
  const pastEnd = shiftDay(start, 6) < today,
    future = start > today;
  return (
    <section className="panel weekly-filters" aria-label="Filtros do controle semanal">
      <div className="field">
        <label className="field-label" htmlFor="semana-cliente">
          Cliente
        </label>
        <select id="semana-cliente" className="control" value={clientId} onChange={e => onClient(e.target.value)}>
          {clients.map(c => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="semana-marketplace">
          Marketplace
        </label>
        <select id="semana-marketplace" className="control" value={scope} onChange={e => onScope(e.target.value)}>
          <option value={GENERAL}>Geral (todos)</option>
          {markets.map(m => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="semana-data">
          Semana que contém o dia
        </label>
        <WeekDayField day={day} onChoose={onWeek} />
      </div>
      <div className="weekly-date-navigation">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => onWeek(shiftDay(start, -7))}
          disabled={!isIsoDay(shiftDay(start, -7))}
          aria-label="Semana anterior"
        >
          ←
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => onWeek(shiftDay(start, 7))}
          disabled={!isIsoDay(shiftDay(start, 7))}
          aria-label="Próxima semana"
        >
          →
        </button>
        <button type="button" className="btn-link" onClick={() => onWeek(currentWeek)} disabled={start === currentWeek}>
          Esta semana
        </button>
      </div>
      <p className="weekly-period">
        <strong>{weekLabel(start)}</strong>
        <span>
          {future ? "Período futuro" : pastEnd ? "Semana encerrada" : "Semana em andamento"} · segunda a domingo
        </span>
      </p>
    </section>
  );
}
