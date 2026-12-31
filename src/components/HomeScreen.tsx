import { HelpNote } from "./HelpNote";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { EMPTY_VALUE, formatMetric, formatMoney, formatMoneyRatio, formatPairs, formatShare } from "../domain/format";
import { adsShare, clientOverviews, homeTotals, totalsNote, type ClientOverview } from "../domain/home";
import { GENERAL, type Workspace } from "../domain/marketplace";
import type { MetricId } from "../domain/metrics";
import { listPendencies, type Pendency } from "../domain/pendencies";
import {
  formatDayMonth,
  formatPeriodSentence,
  formatPeriodShort,
  monthLabel,
  type CalendarDay,
  type Period,
} from "../domain/period";
import { ratio } from "../domain/ratio";
import { areaRole } from "../ui/areaRoles";
import { useAreas } from "../ui/areas";
import { readHomeSort, saveHomeSort } from "../ui/screenFilters";
import { indicatorLabel } from "../ui/indicators";
import { describePendency } from "../ui/pendencyText";
import { buildPeriodGroups } from "../ui/periodOptions";
import { loadPricingClients, type PricingClient } from "../ui/pricingSamples";
import { count } from "../ui/texts";
import { migrateClientLinks } from "../ui/clientCatalogBridge";
import { ClientLinkDialog } from "./ClientLinkDialog";
import { GoalLine } from "./GoalLine";
import { MetricTrend } from "./MetricTrend";
import { BatchPdfButton } from "./BatchPdfButton";
import { MonthlyReportButton } from "./MonthlyReportButton";
import { PeriodSelect } from "./PeriodSelect";
import { changeMath } from "../ui/realMath";
import { ProfitLine } from "./ProfitLine";
import { clientStatus, sortOverviews, type ClientStatus, type HomeSort } from "../domain/homeStatus";
import { homeProfit } from "../ui/homeProfit";

type Open = (clientId: string, marketplaceId: string, period: Period) => void;
type Quick = (clientId: string, period: Period) => void;
type Props = {
  base: Workspace;
  period: Period;
  today: CalendarDay;
  onPeriodChange: (period: Period) => void;
  onOpen: Open;
  onQuickEntry: Quick;
  onSummary: Quick;
  onNotice?: (text: string, kind: "success" | "error") => void;
  onGoal: (clientId: string, period: Period, cents: number | null) => boolean;
};

const CARD_METRICS: readonly MetricId[] = ["revenue", "avgPerDay", "adsPerPair"];
const SHARE_LABEL = "Ads em % do faturamento";
const SORTS: readonly { id: HomeSort; label: string }[] = [
  { id: "registered", label: "Ordem do cadastro" },
  { id: "urgency", label: "Maior urgência" },
  { id: "revenue", label: "Maior faturamento" },
  { id: "drop", label: "Maior queda %" },
  { id: "adsShare", label: "Maior Ads %" },
];
const STATUS_WORD: Record<ClientStatus["level"], string> = {
  critical: "Crítico",
  attention: "Atenção",
  ok: "Dentro do combinado",
  neutral: "",
};
const names = new Intl.ListFormat("pt-BR");

/** Todos os clientes lado a lado: resultado do mês, últimos seis meses e o que falta lançar. */
export function HomeScreen({
  base,
  period,
  today,
  onPeriodChange,
  onOpen,
  onQuickEntry,
  onSummary,
  onGoal,
  onNotice = () => {},
}: Props) {
  const [pricing, setPricing] = useState<readonly PricingClient[] | null>(null);
  const [linking, setLinking] = useState(false);
  const { openPricing } = useAreas();
  const [sort, setSort] = useState<HomeSort>(() =>
    typeof localStorage === "undefined" ? "registered" : readHomeSort(localStorage),
  );
  useEffect(() => {
    let active = true;
    void migrateClientLinks(base).catch(() => {
      if (active) onNotice("Não foi possível migrar os vínculos. Confira Cadastro de clientes.", "error");
    });
    return () => {
      active = false;
    };
  }, [base, onNotice]);
  // O Início é montado a cada visita: os preços salvos no Precificador entram na volta.
  useEffect(() => {
    let active = true;
    loadPricingClients().then(
      clients => active && setPricing(clients),
      () => {
        /* sem o Precificador, o Início só não mostra a estimativa */
      },
    );
    return () => {
      active = false;
    };
  }, []);
  const items = useMemo(() => clientOverviews(base, period, today), [base, period, today]);
  const pendencies = useMemo(() => listPendencies(base, today), [base, today]);
  const totals = homeTotals(items);
  const statuses = useMemo(
    () => new Map(items.map(item => [item.client.id, clientStatus(base, item.client.id, period, today)])),
    [base, items, period, today],
  );
  const sorted = useMemo(
    () => sortOverviews(items, sort, id => statuses.get(id)?.level ?? "neutral"),
    [items, sort, statuses],
  );
  const profit = useMemo(() => homeProfit(base, period, pricing), [base, period, pricing]);
  return (
    <div className="page">
      <header className="home-header">
        <div>
          <div className="help-row">
            <h1 className="page-title">Todos os clientes</h1>
            <HelpNote label="Como ler os cartões dos clientes">
              Variação contra {formatPeriodSentence(items[0]?.view.previousPeriod ?? period)}. ≈ é estimativa: o mês
              anterior é contado pelos mesmos dias. Barra vazada é mês ainda sem todos os dias. Marketplace que não
              vendeu no mês: lance zero para ele sair das pendências.
            </HelpNote>
          </div>
          <p className="page-role">
            {areaRole("inicio")} {totalsNote(items, period)}
          </p>
        </div>
        <div className="home-period">
          <button type="button" className="btn-secondary btn-compact" onClick={() => setLinking(true)}>
            Cadastro de clientes
          </button>
          {linking && <ClientLinkDialog base={base} onClose={() => setLinking(false)} />}
          <BatchPdfButton base={base} period={period} today={today} />
          <div className="field">
            <PeriodSelect
              id="inicio-periodo"
              value={period}
              groups={buildPeriodGroups(base.records, period, today)}
              onChange={onPeriodChange}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="inicio-ordem">
              Ordenar por
            </label>
            <select
              id="inicio-ordem"
              className="control"
              value={sort}
              onChange={event => {
                const next = event.target.value as HomeSort;
                setSort(next);
                saveHomeSort(localStorage, next);
              }}
            >
              {SORTS.map(option => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>
      <main className="home" tabIndex={-1} aria-label="Todos os clientes">
        {totals && (
          <dl className={profit ? "home-totals home-totals--six" : "home-totals"}>
            <Total label={indicatorLabel("revenue")} value={formatMoney(totals.revenueCents)} tone="lavender" />
            <Total label={indicatorLabel("pairs")} value={formatPairs(totals.pairsSold)} tone="mint" />
            <Total label={indicatorLabel("ads")} value={formatMoney(totals.adsSpendCents)} />
            <Total
              label={indicatorLabel("adsPerPair")}
              value={
                totals.pairsSold === 0 ? EMPTY_VALUE : formatMoneyRatio(ratio(totals.adsSpendCents, totals.pairsSold))
              }
            />
            <Total label={SHARE_LABEL} value={formatShare(adsShare(totals))} />
            {profit && (
              <Total
                label="Lucro estimado"
                value={`≈ ${formatMoney(profit.cents)}`}
                title={`${profit.parts.map(part => `${part.name}: ${formatMoney(part.cents)}`).join(" + ")} = ${formatMoney(profit.cents)}`}
                action={
                  profit.missing.length > 0 ? { label: "Vincular preços", run: () => setLinking(true) } : undefined
                }
                note={
                  profit.missing.length > 0
                    ? `Sem ${names.format(profit.missing)}: faltam preços vinculados.`
                    : `${count(profit.counted, "cliente", "clientes")} com preços vinculados.`
                }
                warn={profit.missing.length > 0}
              />
            )}
          </dl>
        )}
        {sorted.map(item => (
          <ClientCard
            key={item.client.id}
            item={item}
            status={statuses.get(item.client.id)!}
            pendencies={pendencies.filter(p => p.client.id === item.client.id)}
            onOpen={onOpen}
            onQuickEntry={onQuickEntry}
          >
            <GoalLine
              key={`${period.year}-${period.month}`}
              base={base}
              clientId={item.client.id}
              clientName={item.client.name}
              period={period}
              today={today}
              onGoal={onGoal}
            />
            <ProfitLine
              base={base}
              clientId={item.client.id}
              clientName={item.client.name}
              period={period}
              pricing={pricing}
              linkedId={
                base.pricingLinks && Object.hasOwn(base.pricingLinks, item.client.id)
                  ? base.pricingLinks[item.client.id]
                  : undefined
              }
              onPrices={openPricing}
              onLink={() => setLinking(true)}
            />
            <div className="home-report-actions">
              <MonthlyReportButton
                base={base}
                clientId={item.client.id}
                clientName={item.client.name}
                scope={GENERAL}
                period={period}
                today={today}
                saved={Boolean(item.view.record)}
                dirty={false}
                onNotice={onNotice}
                onEnterMissing={market => onOpen(item.client.id, market, period)}
              />
              {item.view.record && (
                <button
                  type="button"
                  className="btn-secondary btn-compact"
                  aria-label={`Resumo para WhatsApp de ${item.client.name}`}
                  onClick={() => onSummary(item.client.id, period)}
                >
                  Resumo para WhatsApp
                </button>
              )}
            </div>
          </ClientCard>
        ))}
      </main>
    </div>
  );
}

type TotalProps = {
  label: string;
  value: string;
  tone?: "mint" | "lavender";
  /** A conta de que saiu o valor. */
  title?: string;
  note?: string;
  warn?: boolean;
  action?: { label: string; run: () => void } | undefined;
};

function Total({ label, value, tone, title, note, warn, action }: TotalProps) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={tone && `metric__value--${tone}`} title={title}>
        {value}
      </dd>
      {note && (
        <dd className={warn ? "home-totals__note home-totals__note--warn" : "home-totals__note"}>
          {note}{" "}
          {action && (
            <button type="button" className="btn-link btn-link--inline" onClick={action.run}>
              {action.label}
            </button>
          )}
        </dd>
      )}
    </div>
  );
}

function savedUntil({ view }: ClientOverview): string {
  const { cutoff, period } = view;
  if (cutoff === null) return "Sem lançamento neste mês";
  switch (cutoff.kind) {
    case "complete":
      return "Mês completo";
    case "future":
      return "Mês ainda não começou";
    case "mixed":
      return "Marketplaces com datas diferentes";
    case "ahead":
      return "Data salva depois de ontem";
    default:
      return cutoff.days ? `Até ${formatDayMonth({ day: cutoff.days, month: period.month })}` : "Sem dias encerrados";
  }
}

type CardProps = {
  item: ClientOverview;
  status: ClientStatus;
  pendencies: readonly Pendency[];
  onOpen: Open;
  onQuickEntry: Quick;
  children: ReactNode;
};

function ClientCard({ item, status, pendencies, onOpen, onQuickEntry, children }: CardProps) {
  const { client, view } = item;
  const comparison = `contra ${formatPeriodSentence(view.previousPeriod)}`;
  return (
    <section className="home-client" aria-label={client.name} data-status={status.level}>
      <div className="home-client__row">
        <div className="home-client__name">
          <h2>
            <button type="button" onClick={() => onOpen(client.id, GENERAL, view.period)}>
              {client.name}
            </button>
          </h2>
          <p className="home-note">{savedUntil(item)}</p>
          {status.level !== "neutral" && (
            <p className={`home-status home-status--${status.level}`}>
              <strong>{STATUS_WORD[status.level]}</strong>
              {status.reasons.length > 0 && `: ${status.reasons.join(" · ")}`}
            </p>
          )}
        </div>
        {CARD_METRICS.map(id => (
          <div key={id}>
            <p className="home-note">{indicatorLabel(id)}</p>
            <p className="home-client__value">{view.metrics ? formatMetric(id, view.metrics[id]) : EMPTY_VALUE}</p>
            {view.variations && (
              <MetricTrend
                id={id}
                change={view.variations[id]}
                changes={view.variations}
                comparison={comparison}
                estimate={id === "revenue" && view.comparison.kind === "proportional"}
                math={changeMath(view, id)}
              />
            )}
          </div>
        ))}
        <div>
          <p className="home-note" title={SHARE_LABEL}>
            Ads em %<span className="sr-only"> do faturamento</span>
          </p>
          <p className="home-client__value">{formatShare(item.share)}</p>
          {item.previousShare && (
            <p className="home-note">
              {formatShare(item.previousShare)} em {formatPeriodShort(view.previousPeriod)}
            </p>
          )}
        </div>
        <MonthBars months={item.months} />
      </div>
      <div className="home-extra">{children}</div>
      {pendencies.length > 0 && <PendingLine items={pendencies} onQuickEntry={onQuickEntry} />}
    </section>
  );
}

/** Faturamento dos últimos meses, na escala do próprio cliente. */
function MonthBars({ months }: { months: ClientOverview["months"] }) {
  const max = Math.max(...months.map(month => month.revenueCents ?? 0));
  const texts = months.map(
    ({ period, revenueCents, partial }) =>
      `${formatPeriodShort(period)}: ${revenueCents === null ? "sem lançamento" : formatMoney(revenueCents)}${partial ? ", parcial" : ""}`,
  );
  return (
    <div className="home-bars" role="img" aria-label={`Faturamento por mês. ${texts.join("; ")}.`}>
      {months.map(({ period, revenueCents, partial }, index) => (
        <div key={texts[index]} title={texts[index]}>
          <div className="home-bars__track">
            {revenueCents !== null && max > 0 && (
              <span
                className={partial ? "is-partial" : undefined}
                style={{ height: `${(revenueCents / max) * 100}%` }}
              />
            )}
          </div>
          <span>{formatPeriodShort(period).slice(0, 3)}</span>
        </div>
      ))}
    </div>
  );
}

function PendingLine({ items, onQuickEntry }: { items: readonly Pendency[]; onQuickEntry: Quick }) {
  const total = items.reduce((sum, item) => sum + item.markets.length, 0);
  const first = items[0]!;
  const where = ({ markets }: Pendency) => (markets.length === 1 ? markets[0]!.name : `${markets.length} marketplaces`);
  return (
    <div className="home-client__pending">
      <p>
        <strong>{count(total, "pendente", "pendentes")}:</strong>{" "}
        {items.map(item => `${describePendency(item)} (${where(item)})`).join(" · ")}
      </p>
      <button
        type="button"
        className="btn-secondary btn-compact"
        aria-label={`Lançar ${formatPeriodSentence(first.period)} de ${first.client.name}`}
        onClick={() => onQuickEntry(first.client.id, first.period)}
      >
        Lançar {monthLabel(first.period.month).toLowerCase()}
      </button>
    </div>
  );
}
