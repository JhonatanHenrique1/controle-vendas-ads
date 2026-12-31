import { useEffect, useMemo, useRef, useState } from "react";
import { GENERAL, marketplaceName, scopedRecords, type Workspace } from "../domain/marketplace";
import type { MetricId } from "../domain/metrics";
import { latestPeriod, openingPeriod } from "../domain/openingPeriod";
import type { CalendarDay, Period } from "../domain/period";
import { buildYearSummary } from "../domain/year";
import { buildMarketTotals, buildYearMonths, YEAR_METRIC_IDS, YEAR_METRICS, type MarketTotal } from "../ui/yearMonths";
import { YearChart } from "./YearChart";
import { YearHead } from "./YearHead";
import { YearMonthTable } from "./YearMonthTable";
import { YearTiles } from "./YearTiles";

type Props = {
  base: Workspace;
  clientId: string;
  clientName: string;
  initialScope: string;
  /** Mês aberto na tela mensal: em janeiro, quem está em dezembro quer ver o ano de dezembro. */
  initialPeriod: Period;
  today: CalendarDay;
  onReport: (year: number, scope: string) => void;
  onClose: () => void;
};

/** Ano sem lançamentos no filtro: oferece o mais recente que tem dados. */
export function EmptyYear({
  year,
  latestYear,
  onOpen,
}: {
  year: number;
  latestYear: number | null;
  onOpen: (year: number) => void;
}) {
  return (
    <div className="year-empty">
      <p role="status">Sem lançamentos em {year} para este filtro.</p>
      {latestYear !== null && (
        <button type="button" className="btn-link" onClick={() => onOpen(latestYear)}>
          Ver {latestYear}
        </button>
      )}
    </div>
  );
}

/** Resumo grande do ano: totais, gráfico mês a mês e totais por marketplace. Só consulta. */
export function YearSummary({
  base,
  clientId,
  clientName,
  initialScope,
  initialPeriod,
  today,
  onReport,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const yearRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog?.showModal();
    // Mantém os controles alcançados pelo teclado abaixo do cabeçalho fixo.
    const head = headRef.current;
    const measureHead = () =>
      dialog?.style.setProperty("--year-head-height", `${(head?.getBoundingClientRect().height ?? 0) + 16}px`);
    const observer = new ResizeObserver(measureHead);
    if (head) observer.observe(head);
    measureHead();
    return () => {
      observer.disconnect();
      dialog?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  const markets = useMemo(
    () =>
      base.marketplaces.filter(
        m => m.clientId === clientId && (m.kind === "marketplace" || base.records.some(r => r.marketplaceId === m.id)),
      ),
    [base, clientId],
  );
  const [chosenScope, setScope] = useState(initialScope);
  const scope = markets.some(m => m.id === chosenScope) ? chosenScope : GENERAL;
  const years = [...new Set([today.year, ...base.records.filter(r => r.clientId === clientId).map(r => r.year)])].sort(
    (a, b) => b - a,
  );
  const records = useMemo(() => scopedRecords(base, clientId, scope), [base, clientId, scope]);
  const [opening] = useState(() => openingPeriod(records, initialPeriod));
  const [year, setYear] = useState(opening.year);
  const [metric, setMetric] = useState<MetricId>("revenue");

  const annual = useMemo(() => buildYearSummary(records, year, today), [records, year, today]);
  const months = useMemo(() => buildYearMonths(annual.months, today), [annual, today]);
  const marketTotals = useMemo(
    () => buildMarketTotals(base, clientId, markets, year, today),
    [base, clientId, markets, year, today],
  );
  const isEmpty = annual.total.count === 0;

  return (
    <dialog
      ref={ref}
      className="year-dialog"
      aria-labelledby="ano-titulo"
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
    >
      <YearHead
        headRef={headRef}
        yearRef={yearRef}
        clientName={clientName}
        markets={markets}
        scope={scope}
        year={year}
        years={years}
        canReport={!isEmpty}
        onScope={setScope}
        onYear={setYear}
        onReport={() => onReport(year, scope)}
        onClose={onClose}
      />
      <YearTiles annual={annual} year={year} />
      <MetricPicker metric={metric} onPick={setMetric} />
      {isEmpty && (
        <EmptyYear
          year={year}
          latestYear={latestPeriod(records)?.year ?? null}
          // O botão some junto com o aviso: o foco vai para o seletor de ano.
          onOpen={next => {
            setYear(next);
            yearRef.current?.focus();
          }}
        />
      )}
      <YearChart months={months} metric={metric} year={year} initialMonth={opening.month} />
      <YearMonthTable months={months} yearAgo={annual.yearAgo} metric={metric} year={year} />
      {scope === GENERAL && <MarketTable totals={marketTotals} year={year} onOpen={setScope} />}
    </dialog>
  );
}

function MetricPicker({ metric, onPick }: { metric: MetricId; onPick: (metric: MetricId) => void }) {
  return (
    <div className="year-controls" role="group" aria-label="Indicador do gráfico">
      {YEAR_METRICS.map(m => (
        <button
          key={m.id}
          type="button"
          className={`market-filter${metric === m.id ? " is-active" : ""}`}
          aria-pressed={metric === m.id}
          onClick={() => onPick(m.id)}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

/** Totais do ano por marketplace; o nome abre o resumo daquele marketplace. */
function MarketTable({
  totals,
  year,
  onOpen,
}: {
  totals: readonly MarketTotal[];
  year: number;
  onOpen: (marketplaceId: string) => void;
}) {
  return (
    <div className="year-table-wrap" role="region" aria-label="Tabela anual por marketplace" tabIndex={0}>
      <table className="year-table wrap-head">
        <caption>Por marketplace em {year}</caption>
        <thead>
          <tr>
            <th scope="col">Marketplace</th>
            {YEAR_METRICS.map(m => (
              <th scope="col" key={m.id}>
                {m.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {totals.map(({ market: m, values, daily, ticket }) => {
            return (
              <tr key={m.id}>
                <th scope="row">
                  <button type="button" className="btn-link" onClick={() => onOpen(m.id)}>
                    {marketplaceName(m)}
                  </button>
                </th>
                {YEAR_METRIC_IDS.map((id, index) => (
                  <td key={id}>
                    {values[index]}
                    {(id === "revenue" || id === "ads") && (
                      <small className="year-table-daily" data-market-daily={id}>
                        Média/dia {daily[id]}
                      </small>
                    )}
                    {id === "revenue" && <small className="year-table-daily">Ticket/par {ticket}</small>}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
