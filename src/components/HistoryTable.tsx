import { HelpNote } from "./HelpNote";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { summarizePeriods } from "../domain/aggregate";
import { recordCutoff } from "../domain/cutoff";
import { EMPTY_VALUE, formatMetric, formatMetricWithShare } from "../domain/format";
import {
  buildMonthView,
  ADS_TREND_HELP,
  PROPORTIONAL_METRICS,
  type MonthView,
  type MetricId,
  type MetricValue,
} from "../domain/metrics";
import {
  formatDayMonth,
  formatPeriodSentence,
  formatPeriodShort,
  periodKey,
  samePeriod,
  type CalendarDay,
  type Period,
} from "../domain/period";
import { recordPeriod, type MonthlyRecord } from "../domain/record";
import { countText, NO_SUM, outsideText, withAllMonths, type HistorySum } from "../ui/historySum";
import { indicators } from "../ui/indicators";
import { changeMath } from "../ui/realMath";
import { ActionNote } from "./ActionNote";
import { TrashIcon } from "./Icons";
import { MetricTrend } from "./MetricTrend";
import { previousPeriod } from "../domain/period";

const COLUMNS = indicators("pairs", "revenue", "ads", "roas", "adsPerPair", "avgPerDay");

const UNDEFINED_SPOKEN = {
  noAds: "sem investimento para calcular",
  noPairs: "sem pares para calcular",
  noDays: "nenhum dia encerrado ainda",
  mixedCutoff: "canais com datas de corte diferentes",
  aheadCutoff: "data de corte posterior a ontem",
} as const;

/** "até 03/11", "data não salva" ou "datas diferentes" quando os totais não cobrem o mês inteiro. */
function cutoffText(record: MonthlyRecord, today: CalendarDay): string | null {
  const cut = recordCutoff(record, today);
  if (cut.kind === "mixed") return "datas diferentes";
  if (cut.kind === "ahead") return "corte após ontem";
  if (cut.kind === "assumed") return cut.days ? "data não salva" : null;
  if (cut.kind === "incomplete" || cut.kind === "saved" || cut.kind === "stale") {
    return `até ${formatDayMonth({ day: cut.days ?? 1, month: record.month })}`;
  }
  return null;
}

type Props = {
  /** Apenas os registros do cliente ativo; a seleção não é persistida. */
  records: readonly MonthlyRecord[];
  /** A média do mês em andamento conta até ontem. */
  today: CalendarDay;
  selected: Period;
  onOpen: (period: Period) => void;
  onDelete: (period: Period) => void;
  clientName?: string;
  /** "Somar meses" guardado por quem usa a tabela, para sobreviver à troca de marketplace. */
  sum?: HistorySum;
  onSumChange?: (next: HistorySum) => void;
  /** Leva ao lançamento do mês aberto. */
  onFill?: () => void;
};

type HistoryItem = {
  key: string;
  period: Period;
  cutoff: string | null;
  view: MonthView;
  cells: { id: MetricId; text: string; spoken: string | null }[];
};

export const HistoryTable = memo(function HistoryTable({
  records,
  today,
  selected,
  onOpen,
  onDelete,
  clientName,
  sum: controlledSum,
  onSumChange,
  onFill,
}: Props) {
  const [ownSum, setOwnSum] = useState<HistorySum>(NO_SUM);
  const { enabled: sumEnabled, keys: chosenKeys } = controlledSum ?? ownSum;
  const changeSum = onSumChange ?? setOwnSum;
  const changeKeys = (keys: readonly string[]) => changeSum({ enabled: sumEnabled, keys });
  const selectedKeys = useMemo(() => new Set(chosenKeys), [chosenKeys]);

  // Valores do histórico só mudam com os registros ou com o dia do calendário.
  const rows = useMemo<HistoryItem[]>(() => {
    const byMonth = new Map(records.map(record => [periodKey(record), record]));
    return records.map(record => {
      const previous = byMonth.get(periodKey(previousPeriod(record)));
      const view = buildMonthView(previous ? [record, previous] : [record], record, today);
      const metrics = view.metrics!;
      return {
        key: periodKey(record),
        period: recordPeriod(record),
        cutoff: cutoffText(record, today),
        view,
        cells: COLUMNS.map(({ id }) => {
          const value = metrics[id];
          return {
            id,
            text: value.defined ? formatMetricWithShare(id, value) : EMPTY_VALUE,
            spoken: value.defined ? null : UNDEFINED_SPOKEN[value.reason],
          };
        }),
      };
    });
  }, [records, today]);
  const availableKeys = useMemo(() => new Set(records.map(periodKey)), [records]);

  // Meses excluídos deixam a seleção. Salvar um mês novo não o inclui sem escolha.
  // Com a escolha vinda de fora nada é retirado: o mês pode existir em outro marketplace.
  useEffect(() => {
    setOwnSum(previous => {
      const keys = previous.keys.filter(key => availableKeys.has(key));
      return keys.length === previous.keys.length ? previous : { ...previous, keys };
    });
  }, [availableKeys]);

  const summary = useMemo(() => summarizePeriods(records, selectedKeys, today), [records, selectedKeys, today]);
  const allSelected = rows.length > 0 && summary.count === rows.length;
  const partiallySelected = summary.count > 0 && !allSelected;
  const chosenCount = controlledSum ? selectedKeys.size : summary.count;
  const outside = outsideText(chosenCount - summary.count);

  function toggleSum(enabled: boolean) {
    changeSum({ enabled, keys: enabled ? rows.map(row => row.key) : [] });
  }
  function selectMonth(key: string, checked: boolean) {
    changeKeys(checked ? [...chosenKeys, key] : chosenKeys.filter(chosen => chosen !== key));
  }

  return (
    <section className="panel history-panel" aria-labelledby="historico-titulo">
      <div className="history-heading">
        <div className="history-heading-copy">
          <div className="help-row">
            <h2 id="historico-titulo" className="panel-title" tabIndex={-1}>
              Histórico Mensal
            </h2>
            <HelpNote label="Como ler as variações do histórico">
              Variação em relação ao mês anterior. ≈ indica comparação pelo ritmo diário. {ADS_TREND_HELP}
            </HelpNote>
          </div>
          {sumEnabled && <p className="history-sum-hint">Marque os meses que deseja somar.</p>}
        </div>
        <div className="history-toolbar">
          {clientName && (
            <p className="history-client" title={clientName}>
              {clientName}
            </p>
          )}
          <label className="history-sum-toggle">
            <input
              type="checkbox"
              role="switch"
              className="history-sum-switch"
              checked={sumEnabled}
              disabled={rows.length === 0 && !sumEnabled}
              onChange={event => toggleSum(event.target.checked)}
            />
            <span>Somar meses</span>
          </label>
        </div>
      </div>
      <span className="sr-only" role="status" aria-atomic="true">
        {sumEnabled ? `${selectionText(summary.count)} ${outside}`.trim() : ""}
      </span>
      {rows.length === 0 ? (
        <ActionNote className="empty-state" actions={onFill ? [{ label: "Lançar este mês", run: onFill }] : []}>
          Nenhum mês salvo para este cliente.
        </ActionNote>
      ) : (
        <>
          <div className="table-scroll" role="region" aria-label="Tabela do histórico" tabIndex={0}>
            <table className="history-table" data-sum-mode={sumEnabled ? "true" : undefined}>
              <caption className="sr-only">
                Meses deste cliente, do mais recente para o mais antigo. O mês aberto está destacado. Use o botão do mês
                para abri-lo no formulário. Excluir pede confirmação.
                {sumEnabled && " Marque as caixas para incluir meses no total selecionado, sem alterar o formulário."}
              </caption>
              <thead>
                <tr>
                  {sumEnabled && (
                    <th scope="col" className="history-check-cell">
                      <SelectionCheckbox
                        label="Selecionar todos os meses"
                        checked={allSelected}
                        indeterminate={partiallySelected}
                        onChange={checked =>
                          changeKeys(
                            checked
                              ? withAllMonths(
                                  chosenKeys,
                                  rows.map(row => row.key),
                                )
                              : [],
                          )
                        }
                      />
                    </th>
                  )}
                  <th scope="col" className="history-period-cell">
                    Mês/Ano
                  </th>
                  {COLUMNS.map(column => (
                    <th scope="col" key={column.id}>
                      {column.label}
                    </th>
                  ))}
                  <th scope="col">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <HistoryRow
                    key={row.key}
                    row={row}
                    isSelected={samePeriod(row.period, selected)}
                    sumEnabled={sumEnabled}
                    isIncluded={selectedKeys.has(row.key)}
                    onSelect={checked => selectMonth(row.key, checked)}
                    onOpen={onOpen}
                    onDelete={onDelete}
                  />
                ))}
              </tbody>
              {sumEnabled && summary.metrics && (
                <tfoot>
                  <tr className="history-summary-row">
                    <th scope="row" colSpan={2} className="history-summary-label">
                      Total selecionado
                      <span>{countText(summary.count, chosenCount)}</span>
                    </th>
                    {COLUMNS.map(({ id }) => (
                      <td key={id} className={`history-summary-value history-summary-value--${id}`}>
                        <MetricCell value={summary.metrics![id]} id={id} />
                      </td>
                    ))}
                    <td className="history-actions" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {sumEnabled && (
            <div className="history-summary-footer">
              <p className="history-summary-note">
                {outside && `${outside} `}
                {summary.metrics === null ? (
                  "Selecione pelo menos um mês para ver os totais."
                ) : summary.hasUncountedMonths ? (
                  "A média diária fica indisponível quando a seleção inclui um mês sem dias encerrados. Retorno s/ Ads: faturamento total ÷ Ads total."
                ) : (
                  <>
                    Média: {formatMetric("pairs", summary.metrics.pairs)}{" "}
                    {formatMetric("pairs", summary.metrics.pairs) === "1" ? "par" : "pares"}÷ {summary.days}{" "}
                    {summary.days === 1 ? "dia considerado" : "dias considerados"} · Retorno s/ Ads: faturamento total ÷
                    Ads total
                  </>
                )}
              </p>
              <button
                type="button"
                className="btn-link history-clear-selection"
                disabled={chosenCount === 0}
                onClick={() => changeKeys([])}
              >
                Limpar seleção
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
});

function selectionText(count: number) {
  return `${count} ${count === 1 ? "mês selecionado" : "meses selecionados"}.`;
}

function SelectionCheckbox({
  label,
  checked,
  indeterminate = false,
  onChange,
}: {
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className="history-checkbox" onClick={event => event.stopPropagation()}>
      <input
        ref={inputRef}
        type="checkbox"
        checked={checked}
        aria-label={label}
        onChange={event => onChange(event.target.checked)}
      />
    </label>
  );
}

function MetricCell({ value, id }: { value: MetricValue; id: MetricId }) {
  return value.defined ? (
    formatMetricWithShare(id, value)
  ) : (
    <>
      <span aria-hidden="true">{EMPTY_VALUE}</span>
      <span className="sr-only">{UNDEFINED_SPOKEN[value.reason]}</span>
    </>
  );
}

function HistoryRow({
  row,
  isSelected,
  sumEnabled,
  isIncluded,
  onSelect,
  onOpen,
  onDelete,
}: {
  row: HistoryItem;
  isSelected: boolean;
  sumEnabled: boolean;
  isIncluded: boolean;
  onSelect: (checked: boolean) => void;
  onOpen: (period: Period) => void;
  onDelete: (period: Period) => void;
}) {
  return (
    <tr
      className={isSelected ? "is-selected" : undefined}
      data-sum-selected={sumEnabled && isIncluded ? "true" : undefined}
      // Somando meses, clicar na linha não abre o mês (evita perder o rascunho sem querer).
      onClick={sumEnabled ? undefined : () => onOpen(row.period)}
    >
      {sumEnabled && (
        <td className="history-check-cell">
          <SelectionCheckbox
            label={`Somar ${formatPeriodSentence(row.period)}`}
            checked={isIncluded}
            onChange={onSelect}
          />
        </td>
      )}
      <th scope="row" className="history-period-cell">
        <button
          type="button"
          className="row-button"
          aria-current={isSelected ? "true" : undefined}
          aria-label={`Abrir ${formatPeriodSentence(row.period)} (${formatPeriodShort(row.period)})${row.cutoff ? `, ${row.cutoff}` : ""}`}
          onClick={event => {
            event.stopPropagation();
            onOpen(row.period);
          }}
        >
          {formatPeriodShort(row.period)}
          {isSelected && <span className="row-current-mark" aria-hidden="true" />}
          {row.cutoff && (
            <span className="row-cutoff" aria-hidden="true">
              {row.cutoff}
            </span>
          )}
        </button>
      </th>
      {row.cells.map(cell => (
        <td key={cell.id} className={cell.spoken ? "cell-empty" : undefined}>
          {cell.spoken ? (
            <>
              <span aria-hidden="true">{cell.text}</span>
              <span className="sr-only">{cell.spoken}</span>
            </>
          ) : (
            cell.text
          )}
          {row.view.variations?.[cell.id].available && (
            <MetricTrend
              id={cell.id}
              change={row.view.variations[cell.id]}
              changes={row.view.variations}
              comparison={`vs ${formatPeriodSentence(row.view.previousPeriod)}`}
              estimate={row.view.comparison.kind === "proportional" && PROPORTIONAL_METRICS.includes(cell.id)}
              math={changeMath(row.view, cell.id)}
            />
          )}
        </td>
      ))}
      <td className="history-actions">
        <button
          type="button"
          className="icon-button icon-button--danger"
          aria-label={`Excluir ${formatPeriodSentence(row.period)}`}
          title={`Excluir ${formatPeriodShort(row.period)}`}
          onClick={event => {
            event.stopPropagation();
            onDelete(row.period);
          }}
        >
          <TrashIcon />
        </button>
      </td>
    </tr>
  );
}
