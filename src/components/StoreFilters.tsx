import { useId, useState, type ReactNode } from "react";
import { isWindowMode, lastClosedMonth, windowEnd, type RangeMode, type StoreRange } from "../domain/consolidated";
import {
  comparePeriods,
  formatPeriodOption,
  parsePeriodKey,
  periodKey,
  type CalendarDay,
  type Period,
} from "../domain/period";
import { formatWeekDay } from "../domain/weekly";
import type { PeriodGroup } from "../ui/periodOptions";
import { STORE_RANGES, type StoreGroup } from "../ui/storeComparison";
import { storeScope } from "../ui/storeWindow";
import { ActionNote } from "./ActionNote";

const ALL = "*";
const CUSTOM = "?";

type RangeProps = {
  mode: RangeMode;
  range: StoreRange;
  period: Period;
  today: CalendarDay;
  /** Nas janelas de 3, 6 e 12 meses, deixa o mês em andamento de fora. */
  closedOnly: boolean;
  periods: readonly PeriodGroup[];
  onPeriodChange: (period: Period) => void;
};

type Props = RangeProps & {
  groups: readonly StoreGroup[];
  storeCount: number;
  selected: ReadonlySet<string>;
  caption: { text: string; warnings: string[] } | null;
  onModeChange: (mode: RangeMode) => void;
  onClosedOnlyChange: (closedOnly: boolean) => void;
  /** `null` volta a incluir todas as lojas. */
  onSelectionChange: (selection: ReadonlySet<string> | null) => void;
  /** Vai para Vendas e Ads, onde as lojas são cadastradas. */
  onRegister: () => void;
};

export function StoreFilters({
  groups,
  storeCount,
  selected,
  caption,
  onModeChange,
  onClosedOnlyChange,
  onSelectionChange,
  onRegister,
  ...rangeProps
}: Props) {
  const { mode, closedOnly } = rangeProps;
  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectionChange(next);
  }

  return (
    <section className="panel consolidated-filters" aria-labelledby="lojas-filtros">
      <div className="weekly-section-heading">
        <h2 className="panel-title" id="lojas-filtros">
          Período e lojas
        </h2>
        <span className="badge" role="status">
          {selected.size} de {storeCount} selecionadas
        </span>
      </div>
      <div className="control-layer consolidated-controls">
        <ClientFilter groups={groups} selected={selected} onSelectionChange={onSelectionChange} />
        <RangePeriod {...rangeProps} />
        <div className="segmented" role="group" aria-label="Intervalo do consolidado">
          {STORE_RANGES.map(item => (
            <button
              type="button"
              className="segmented__item"
              key={item.id}
              aria-pressed={item.id === mode}
              onClick={() => onModeChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {(isWindowMode(mode) || caption) && (
          <div className="consolidated-window">
            {isWindowMode(mode) && (
              <label className="check-option">
                <input
                  type="checkbox"
                  checked={closedOnly}
                  onChange={event => onClosedOnlyChange(event.currentTarget.checked)}
                />
                <span>Apenas meses fechados</span>
              </label>
            )}
            {caption && (
              <p className="consolidated-caption" role="status">
                <strong>{caption.text}</strong>
                {caption.warnings.map(warning => (
                  <span className="consolidated-caption__warning" key={warning}>
                    {warning}
                  </span>
                ))}
              </p>
            )}
          </div>
        )}
      </div>
      <Collapse id="lojas-escolha" label="Escolher clientes e marketplaces">
        <div className="summary-actions">
          <button
            type="button"
            className="btn-ghost"
            disabled={selected.size === storeCount}
            onClick={() => onSelectionChange(null)}
          >
            Selecionar todas
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={!selected.size}
            onClick={() => onSelectionChange(new Set())}
          >
            Limpar seleção
          </button>
        </div>
        <div className="consolidated-groups">
          {groups.map(group => (
            <fieldset key={group.id}>
              <legend>{group.name}</legend>
              <div className="consolidated-options">
                {group.stores.map(store => (
                  <label key={store.id}>
                    <input type="checkbox" checked={selected.has(store.id)} onChange={() => toggle(store.id)} />
                    <span>{store.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </Collapse>
      {!storeCount && (
        <ActionNote actions={[{ label: "Cadastrar loja", run: onRegister }]}>
          Nenhuma loja cadastrada para somar.
        </ActionNote>
      )}
    </section>
  );
}

/** Atalho para ver um cliente só; a escolha loja a loja continua no painel recolhido. */
function ClientFilter({
  groups,
  selected,
  onSelectionChange,
}: Pick<Props, "groups" | "selected" | "onSelectionChange">) {
  const scope = storeScope(groups, selected);
  return (
    <div className="field">
      <label className="field-label" htmlFor="lojas-cliente">
        Cliente
      </label>
      <select
        id="lojas-cliente"
        className="control"
        value={scope.kind === "client" ? scope.id : scope.kind === "all" ? ALL : CUSTOM}
        title={scope.kind === "client" ? scope.name : undefined}
        disabled={!groups.length}
        onChange={event => {
          const group = groups.find(item => item.id === event.currentTarget.value);
          onSelectionChange(group ? new Set(group.stores.map(store => store.id)) : null);
        }}
      >
        <option value={ALL}>Todos os clientes</option>
        {scope.kind === "custom" && (
          <option value={CUSTOM} disabled>
            Escolha personalizada
          </option>
        )}
        {groups.map(group => (
          <option key={group.id} value={group.id}>
            {group.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Abre e fecha pela altura da grade, sem medir nada; fechado, o conteúdo sai da ordem do teclado. */
function Collapse({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const labelId = useId();
  return (
    <div className="collapse-group">
      <button
        type="button"
        className="collapse-toggle"
        id={labelId}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
          <path
            d="m4 2 4 4-4 4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {label}
      </button>
      <div id={id} className="collapse" data-open={open} inert={!open} role="region" aria-labelledby={labelId}>
        <div className="collapse__body">{children}</div>
      </div>
    </div>
  );
}

/** Escolha do mês ou do ano; nos intervalos sem escolha, só as datas. */
function RangePeriod({ mode, range, period, today, closedOnly, periods, onPeriodChange }: RangeProps) {
  if (mode === "all")
    return (
      <p className="form-hint consolidated-fixed">
        {range.kind === "months" && range.months.length
          ? "Todos os fechamentos mensais disponíveis."
          : "Sem lançamentos."}
      </p>
    );
  if (range.kind === "days")
    return (
      <p className="form-hint consolidated-fixed">
        {formatWeekDay(range.start)} a {formatWeekDay(range.end)} · lançamentos do Controle semanal
      </p>
    );
  if (mode === "year")
    return (
      <div className="field">
        <label className="field-label" htmlFor="lojas-ano">
          Ano
        </label>
        <select
          id="lojas-ano"
          className="control"
          value={period.year}
          onChange={event => onPeriodChange({ year: Number(event.currentTarget.value), month: period.month })}
        >
          {periods.map(group => (
            <option key={group.year} value={group.year}>
              {group.year}
            </option>
          ))}
        </select>
      </div>
    );
  const windowed = isWindowMode(mode);
  // Só com meses fechados, o mês em andamento não é um fim possível para a janela.
  const last = windowed && closedOnly ? lastClosedMonth(today) : null;
  const options = last
    ? periods
        .map(group => ({ ...group, periods: group.periods.filter(option => comparePeriods(option, last) <= 0) }))
        .filter(group => group.periods.length)
    : periods;
  return (
    <div className="field">
      <label className="field-label" htmlFor="lojas-periodo">
        {windowed ? "Último mês do intervalo" : "Mês/Ano"}
      </label>
      <select
        id="lojas-periodo"
        className="control"
        value={periodKey(windowed ? windowEnd(period, today, closedOnly) : period)}
        onChange={event => {
          const next = parsePeriodKey(event.currentTarget.value);
          if (next) onPeriodChange(next);
        }}
      >
        {options.map(group => (
          <optgroup key={group.year} label={String(group.year)}>
            {group.periods.map(option => (
              <option key={periodKey(option)} value={periodKey(option)}>
                {formatPeriodOption(option)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
