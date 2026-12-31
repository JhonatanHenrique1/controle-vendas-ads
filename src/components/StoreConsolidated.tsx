import { useEffect, useMemo, useRef, useState } from "react";
import {
  comparableStoreWindows,
  consolidateRange,
  previousStoreRange,
  storeGroups,
  storeRange,
  isWindowMode,
  type RangeMode,
} from "../domain/consolidated";
import { comparableYear } from "../domain/consolidatedYear";
import { describeWindow, monthlyAverage } from "../domain/monthWindow";
import type { Workspace } from "../domain/marketplace";
import { periodKey, type CalendarDay, type Period } from "../domain/period";
import type { ConsolidatedView } from "../ui/areas";
import { buildPeriodGroups } from "../ui/periodOptions";
import { priorPeriodNote, windowCaption } from "../ui/storeWindow";
import { dailyCoverageText, STORE_RANGES, type StoreGroup, type StoreSummary } from "../ui/storeComparison";
import { ClientComparison } from "./ClientComparison";
import { areaRole } from "../ui/areaRoles";
import { readStoreFilters, saveStoreFilters, STORE_DEFAULTS, type StoreFilterChoice } from "../ui/screenFilters";
import { ClientSelect } from "./ClientSelect";
import { HelpNote } from "./HelpNote";
import { ClientStoreTable } from "./ClientStoreTable";
import { compareMarketplaces } from "../domain/marketplaceComparison";
import { MarketplaceComparison } from "./MarketplaceComparison";
import { StoreFilters } from "./StoreFilters";
import { StoreTotals } from "./StoreTotals";
import { RevenueAdsChart } from "./RevenueAdsChart";
import { storesPerMonth, sumByMonth, trendMonths, trendPeriods } from "../domain/trend";
import { channelMix, familyChannels } from "../domain/channelMix";
import { ChannelMixChart } from "./ChannelMixChart";
import { MonthCompare } from "./MonthCompare";
import { YearEvolution } from "./YearEvolution";
import { trendInsight } from "../ui/trendInsight";

type Props = {
  base: Workspace;
  initialPeriod: Period;
  /** Recorte pedido por um atalho de outra tela; sem ele abre no mês, com todas as lojas. */
  view?: ConsolidatedView | null;
  today: CalendarDay;
  onClose: () => void;
  onClient: (id: string, period: Period) => void;
  onWeekly?: () => void;
  /** Abre o cadastro de loja em Vendas e Ads. */ onRegister?: () => void;
};

export function StoreConsolidated({
  base,
  initialPeriod,
  view = null,
  today,
  onClose,
  onClient,
  onWeekly = onClose,
  onRegister = onClose,
}: Props) {
  const [period, setPeriod] = useState(initialPeriod);
  const groups = useMemo(() => storeGroups(base), [base]);
  const all = useMemo(() => groups.flatMap(group => group.stores.map(store => store.id)), [groups]);
  const [saved] = useState(() =>
    typeof localStorage === "undefined" ? STORE_DEFAULTS : readStoreFilters(localStorage, all),
  );
  // Quem chega por um atalho vê o recorte do atalho, sem trocar os filtros guardados.
  const [mode, setMode] = useState<RangeMode>(view?.mode ?? saved.mode);
  const [closedOnly, setClosedOnly] = useState(saved.closedOnly);
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(() =>
    view?.clientId
      ? new Set(base.marketplaces.filter(market => market.clientId === view.clientId).map(market => market.id))
      : saved.selection,
  );
  const remember = (change: Partial<StoreFilterChoice>) =>
    saveStoreFilters(localStorage, { mode, closedOnly, selection, ...change }, all);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);

  const selected = useMemo(() => new Set(all.filter(id => selection === null || selection.has(id))), [all, selection]);
  const records = useMemo(() => base.records.filter(r => selected.has(r.marketplaceId)), [base.records, selected]);
  const range = useMemo(
    () => storeRange(mode, period, today, records, closedOnly),
    [mode, period, today, records, closedOnly],
  );
  const caption = useMemo(
    () => windowCaption(range, describeWindow(range, records, today), today),
    [range, records, today],
  );
  const perMonth = useMemo(() => monthlyAverage(records, range, today), [records, range, today]);
  const monthly = useMemo(() => sumByMonth(records), [records]);
  // Evolução mês a mês das lojas escolhidas: a janela dos totais ou, num mês só e em 30 dias, 12 meses.
  const evolution = useMemo(
    () => trendMonths(monthly, trendPeriods(range, period, today), today, storesPerMonth(records)),
    [monthly, records, range, period, today],
  );
  // Variação e aviso usam todas as lojas escolhidas; os totais acima comparam as mesmas lojas.
  const insight = useMemo(
    () =>
      trendInsight({
        months: evolution,
        records: monthly,
        today,
        limit: null,
        lastYear: mode === "year",
        stores: periods => {
          const keys = new Set(periods.map(periodKey));
          return new Set(records.filter(row => keys.has(periodKey(row))).map(row => row.marketplaceId)).size;
        },
      }),
    [evolution, monthly, records, today, mode],
  );
  const storesPerYear = useMemo(() => {
    const years = new Map<number, Set<string>>();
    for (const row of records) years.set(row.year, (years.get(row.year) ?? new Set()).add(row.marketplaceId));
    return new Map([...years].map(([year, ids]) => [year, ids.size]));
  }, [records]);
  const mix = useMemo(
    () => channelMix(base, familyChannels(base, selected), range, today),
    [base, selected, range, today],
  );
  const summary = useMemo(() => consolidateRange(base, selected, range, today), [base, selected, range, today]);
  const previous = useMemo(
    () => consolidateRange(base, selected, previousStoreRange(range), today),
    [base, selected, range, today],
  );
  // A variação dos totais usa só lojas lançadas nos dois períodos; os totais mostram todas.
  const comparable = useMemo(
    () => comparableStoreWindows(base, selected, range, today),
    [base, selected, range, today],
  );
  const yearComparison = useMemo(() => {
    if (mode === "year") return comparableYear(base, selected, period.year, today);
    if (mode !== "all") return null;
    const lastYear = records.length ? Math.max(...records.map(r => r.year)) : today.year;
    return comparableYear(base, selected, lastYear, today);
  }, [base, selected, records, mode, period.year, today]);
  // Total de cada cliente com as mesmas regras do consolidado (somas exatas, dias de corte).
  const clientSummaries = useMemo(
    () =>
      new Map(
        groups.map(group => [
          group.id,
          consolidateRange(
            base,
            new Set(group.stores.map(store => store.id).filter(id => selected.has(id))),
            range,
            today,
          ),
        ]),
      ),
    [base, groups, selected, range, today],
  );
  const storeNames = useMemo(
    () =>
      new Map(
        groups.flatMap(group =>
          group.stores.map(
            store => [store.id, groups.length > 1 ? `${group.name} · ${store.name}` : store.name] as const,
          ),
        ),
      ),
    [groups],
  );
  const periods = useMemo(
    () => buildPeriodGroups(base.records, initialPeriod, today),
    [base.records, initialPeriod, today],
  );
  const comparison = STORE_RANGES.find(item => item.id === mode)?.comparison ?? "";
  const coverageAction =
    summary.rows.size || !all.length
      ? null
      : !selected.size
        ? { label: "Selecionar todas as lojas", run: () => setSelection(null) }
        : range.kind === "days"
          ? { label: "Abrir Controle semanal", run: onWeekly }
          : { label: "Abrir lançamentos", run: onClose };

  return (
    <main className="page consolidated-page">
      <header className="weekly-page-head">
        <div>
          <h1 className="page-title" ref={title} tabIndex={-1}>
            Consolidado de lojas
          </h1>
          <p className="page-role">{areaRole("consolidado")}</p>
        </div>
        <div className="client-controls">
          <ClientSelect
            clients={base.clients}
            value={null}
            all
            action="Abrir cliente no mensal"
            onClient={id => onClient(id, period)}
            onAll={() => {}}
          />
          <button type="button" className="btn-secondary" onClick={onClose}>
            Voltar ao mensal
          </button>
        </div>
      </header>
      <StoreFilters
        mode={mode}
        range={range}
        period={period}
        today={today}
        closedOnly={closedOnly}
        caption={caption}
        onClosedOnlyChange={next => {
          setClosedOnly(next);
          remember({ closedOnly: next });
        }}
        periods={periods}
        groups={groups}
        storeCount={all.length}
        selected={selected}
        onModeChange={next => {
          setMode(next);
          remember({ mode: next });
        }}
        onPeriodChange={setPeriod}
        onSelectionChange={next => {
          setSelection(next);
          remember({ selection: next });
        }}
        onRegister={onRegister}
      />
      <StoreTotals
        summary={summary}
        windows={comparable}
        year={yearComparison}
        comparison={comparison}
        storeNames={storeNames}
        perMonth={perMonth}
        windowSize={isWindowMode(mode) && range.kind === "months" ? range.months.length : null}
        priorNote={isWindowMode(mode) ? priorPeriodNote(range, comparable) : null}
        coverageText={dailyCoverageText(summary, selected.size, range)}
        coverageAction={coverageAction}
      />
      <RevenueAdsChart
        months={evolution}
        limit={null}
        scopeName={selected.size === all.length ? "todas as lojas" : "lojas selecionadas"}
        insight={insight}
      />
      {(mode === "twelve" || mode === "year" || mode === "all") &&
        range.kind === "months" &&
        range.months.length > 0 && (
          <YearEvolution records={monthly} lastYear={range.months.at(-1)!.year} today={today} stores={storesPerYear} />
        )}
      <MonthCompare records={monthly} period={period} today={today} scopeName="as lojas escolhidas" />
      <ChannelMixChart rows={mix} comparison={comparison} scopeName="todas as lojas escolhidas" />
      <MarketplaceComparison comparison={compareMarketplaces(base.marketplaces, summary.rows)} />
      <ClientComparison base={base} stores={selected} range={range} today={today} />
      {selected.size > 0 && (
        <StoreDetails
          groups={groups}
          selected={selected}
          rows={summary.rows}
          previousRows={previous.rows}
          clientSummaries={clientSummaries}
          comparison={comparison}
        />
      )}
    </main>
  );
}

type DetailsProps = {
  groups: readonly StoreGroup[];
  selected: ReadonlySet<string>;
  rows: StoreSummary["rows"];
  previousRows: StoreSummary["rows"];
  clientSummaries: ReadonlyMap<string, StoreSummary>;
  comparison: string;
};

function StoreDetails({ groups, selected, rows, previousRows, clientSummaries, comparison }: DetailsProps) {
  return (
    <section className="store-details" aria-labelledby="lojas-detalhes">
      <header className="help-row">
        <h2 className="panel-title" id="lojas-detalhes">
          Detalhamento por loja
        </h2>
        <HelpNote label="Como ler o detalhamento por loja">
          Uma tabela por cliente. Variação do faturamento {comparison}; ≈ indica comparação pelo ritmo diário. Em
          Retorno s/ Ads e Ads por par do total, a conta usa as somas, não a média das lojas.
        </HelpNote>
      </header>
      <div className="store-details-grid">
        {groups.map(group => {
          const stores = group.stores.filter(store => selected.has(store.id));
          if (stores.length === 0) return null;
          return (
            <ClientStoreTable
              key={group.id}
              client={{ ...group, stores }}
              rows={rows}
              previousRows={previousRows}
              totals={clientSummaries.get(group.id)?.totals ?? null}
              comparison={comparison}
            />
          );
        })}
      </div>
    </section>
  );
}
