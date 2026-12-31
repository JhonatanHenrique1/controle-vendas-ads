import { summarizeDailyMoney, type PeriodSummary } from "./aggregate";
import type { Cutoff } from "./cutoff";
import { formatVariation } from "./format";
import { GENERAL, marketplaceName, scopedRecords, type Workspace } from "./marketplace";
import {
  buildMonthView,
  computeDailyMetrics,
  computeVariation,
  PROPORTIONAL_METRICS,
  type MetricId,
  type MetricValue,
  type MonthView,
  type Variation,
} from "./metrics";
import {
  formatDayMonth,
  formatPeriodTitle,
  monthLabel,
  periodKey,
  previousPeriod,
  type CalendarDay,
  type Period,
} from "./period";
import { ratio, roundScaled, sumRatios, type Ratio } from "./ratio";
import { ticketFromMetrics } from "./ticket";
import { buildYearMonthView, buildYearSummary } from "./year";

export type ReportMode = { kind: "month"; period: Period } | { kind: "year"; year: number };
export type ReportMetricId = MetricId | "ticketPerPair" | "revenuePerDay" | "adsPerDay";
export const REPORT_INDICATORS: readonly { id: ReportMetricId; label: string; unit: MetricId }[] = [
  { id: "revenue", label: "Faturamento", unit: "revenue" },
  { id: "pairs", label: "Pares vendidos", unit: "pairs" },
  { id: "ticketPerPair", label: "Ticket médio por par", unit: "revenue" },
  { id: "ads", label: "Gasto em Ads", unit: "ads" },
  { id: "roas", label: "Retorno s/ Ads", unit: "roas" },
  { id: "adsPerPair", label: "Ads por par", unit: "adsPerPair" },
  { id: "revenuePerDay", label: "Faturamento/dia", unit: "revenue" },
  { id: "avgPerDay", label: "Pares/dia", unit: "avgPerDay" },
  { id: "adsPerDay", label: "Ads/dia", unit: "ads" },
];
export type ReportValues = Readonly<Record<ReportMetricId, MetricValue | null>>;
export type ReportChanges = Readonly<Record<ReportMetricId, Variation>>;
/** Marketplace com venda ou gasto em um dos meses comparados e sem nenhum lançamento no outro. */
export type OneSidedMarket = {
  id: string;
  name: string;
  /** `missing` falta no mês do relatório; `entered` só existe nele. */
  side: "missing" | "entered";
  /** Parte do faturamento do cliente no mês em que o marketplace foi lançado. */
  share: Ratio;
};
/** Um lado de comparação: valores da base, variações e marketplaces com venda em só um dos meses. */
type ReportComparison = { values: ReportValues; changes: ReportChanges; estimate: boolean; oneSided: OneSidedMarket[] };
export type ReportMonth = {
  period: Period;
  values: ReportValues;
  changes: ReportChanges;
  status: string;
  partial: boolean;
  present: boolean;
  cutoff: Cutoff | null;
  estimate: boolean;
  oneSided: OneSidedMarket[];
  /** O mesmo mês, comparado com o mês igual do ano anterior. */
  yearAgo: ReportComparison;
};
export type PerformanceReport = {
  clientName: string;
  scopeName: string;
  general: boolean;
  mode: ReportMode;
  periodLabel: string;
  values: ReportValues;
  changes: ReportChanges;
  /** `comparison` e `coverage` são textos do relatório mensal; no anual ficam vazios. */
  comparison: string;
  coverage: string;
  comparableCount: number;
  estimate: boolean;
  months: ReportMonth[];
  markets: {
    id: string;
    name: string;
    values: ReportValues;
    changes: ReportChanges;
    coverage: string;
    estimate: boolean;
    savedMonths: number;
    comparableCount: number;
  }[];
};

function values(metrics: MonthView["metrics"], daily: ReturnType<typeof summarizeDailyMoney>): ReportValues {
  return {
    pairs: metrics?.pairs ?? null,
    revenue: metrics?.revenue ?? null,
    ads: metrics?.ads ?? null,
    roas: metrics?.roas ?? null,
    adsPerPair: metrics?.adsPerPair ?? null,
    avgPerDay: metrics?.avgPerDay ?? null,
    ticketPerPair: ticketFromMetrics(metrics),
    revenuePerDay: daily?.revenue ?? null,
    adsPerDay: daily?.ads ?? null,
  };
}

function compare(current: ReportValues, before: ReportValues): ReportChanges {
  return Object.fromEntries(
    REPORT_INDICATORS.map(({ id }) => [
      id,
      current[id] ? computeVariation(current[id], before[id]) : { available: false, reason: "undefinedMetric" },
    ]),
  ) as ReportChanges;
}

export const FUTURE_STATUS = "Período futuro";

function monthStatus(view: MonthView): string {
  if (!view.record) return "Sem lançamento";
  const cutoff = view.cutoff;
  if (cutoff?.kind === "mixed") return "Datas de corte diferentes";
  if (cutoff?.kind === "ahead") return "Data de corte posterior a ontem";
  if (cutoff?.kind === "future") return FUTURE_STATUS;
  if (cutoff?.kind === "complete") return "Mês completo";
  if (cutoff?.kind === "assumed") return "Parcial, sem data de corte salva";
  return cutoff?.days
    ? `Parcial até ${formatDayMonth({ month: view.period.month, day: cutoff.days })}`
    : "Sem dias encerrados";
}

type Records = ReturnType<typeof scopedRecords>;
type OneSided = (period: Period, before: Period) => OneSidedMarket[];

function monthValues(records: Records, period: Period, today: CalendarDay): ReportValues {
  const view = buildMonthView(records, period, today);
  return values(view.metrics, view.record ? computeDailyMetrics(view.record, today) : null);
}

function monthly(
  records: Records,
  period: Period,
  today: CalendarDay,
  viewOf: typeof buildMonthView = buildMonthView,
  oneSided: OneSided = () => [],
): ReportMonth {
  const current = monthValues(records, period, today);
  const against = (base: Period) => {
    const view = viewOf(records, period, today, base);
    const before = monthValues(records, base, today);
    return {
      view,
      values: before,
      changes: { ...compare(current, before), ...view.variations },
      estimate: view.comparison.kind === "proportional",
      oneSided: oneSided(period, base),
    };
  };
  const { view, changes, estimate, oneSided: monthSides } = against(previousPeriod(period));
  const { view: _, ...yearAgo } = against({ year: period.year - 1, month: period.month });
  return {
    period,
    values: current,
    changes,
    status: monthStatus(view),
    present: view.record !== null,
    partial: view.record !== null && view.cutoff?.kind !== "complete",
    cutoff: view.cutoff,
    estimate,
    oneSided: monthSides,
    yearAgo,
  };
}

/**
 * Marketplaces com venda ou gasto em um dos meses e sem nenhum lançamento no outro. A variação do
 * total inclui essa entrada ou saída, e o relatório avisa. Um mês em "Lançamentos anteriores"
 * guarda o total sem separar canais: nele não dá para dizer quem faltou.
 */
function oneSidedMarkets(base: Workspace, clientId: string): OneSided {
  const rows = base.records.filter(row => row.clientId === clientId);
  const legacy = new Set(base.marketplaces.filter(item => item.kind === "legacy").map(item => item.id));
  const only = (from: typeof rows, to: typeof rows, side: OneSidedMarket["side"]) => {
    const revenue = from.reduce((sum, row) => sum + BigInt(row.revenueCents), 0n);
    return from
      .filter(
        row =>
          (row.pairsSold > 0 || row.revenueCents > 0 || row.adsSpendCents > 0) &&
          !to.some(other => other.marketplaceId === row.marketplaceId),
      )
      .map(row => ({ id: row.marketplaceId, side, share: revenue > 0n ? ratio(row.revenueCents, revenue) : ratio(0) }));
  };
  return (period, before) => {
    const [now, then] = [period, before].map(({ year, month }) =>
      rows.filter(row => row.year === year && row.month === month),
    ) as [typeof rows, typeof rows];
    if (!now.length || !then.length || [...now, ...then].some(row => legacy.has(row.marketplaceId))) return [];
    const found = [...only(then, now, "missing"), ...only(now, then, "entered")];
    return base.marketplaces.flatMap(market =>
      found.filter(item => item.id === market.id).map(item => ({ ...item, name: marketplaceName(market) })),
    );
  };
}

/** Marketplaces que venderam no mês anterior e ainda não têm lançamento neste mês. */
export function missingMarkets(base: Workspace, clientId: string, period: Period): OneSidedMarket[] {
  return oneSidedMarkets(base, clientId)(period, previousPeriod(period)).filter(
    item => item.side === "missing" && item.share.num > 0n,
  );
}

const nameList = new Intl.ListFormat("pt-BR");
/** "TikTok Shop e Shein" e quanto eles somam do faturamento, "30,0%". */
export function oneSidedSummary(items: readonly OneSidedMarket[]): { names: string; share: string } {
  return {
    names: nameList.format(items.map(item => item.name)),
    share: formatVariation(roundScaled(sumRatios(items.map(item => item.share)), 3)).replace("+", ""),
  };
}

/**
 * Frase sobre os marketplaces lançados em só um dos dois meses, que mudam a variação do total.
 * Vazia quando cada um deles pesa menos de 1% do faturamento.
 */
export function oneSidedNote({ period, oneSided }: Pick<ReportMonth, "period" | "oneSided">): string {
  const [now, before] = [period, previousPeriod(period)].map(({ month }) => monthLabel(month).toLowerCase()) as [
    string,
    string,
  ];
  const part = (side: OneSidedMarket["side"], lead: string, absent: string, present: string) => {
    const items = oneSided.filter(item => item.side === side && roundScaled(item.share, 3) >= 10n);
    if (!items.length) return [];
    const { names, share } = oneSidedSummary(items);
    return [`${lead} de ${names}, sem lançamento em ${absent} (${share} do faturamento de ${present})`];
  };
  const parts = [...part("missing", "a falta", now, before), ...part("entered", "a entrada", before, now)];
  return parts.length ? `As variações incluem ${parts.join(", e ")}.` : "";
}

const fromSummary = (summary: PeriodSummary) => values(summary.metrics, summarizeDailyMoney(summary));

/** Último dia dos totais de um mês incompleto, quando há uma data salva e igual para todos os canais. */
const savedDay = (cutoff: Cutoff | null) => (cutoff?.kind === "assumed" ? null : cutoff?.days || null);

/** "Dezembro 2026" no mês completo; "Dezembro 2026, até 13/12" no parcial. */
function monthTitle({ period, partial, cutoff }: ReportMonth): string {
  const title = formatPeriodTitle(period);
  if (!partial) return title;
  if (cutoff?.kind === "mixed") return `${title}, parcial (datas diferentes por canal)`;
  const day = savedDay(cutoff);
  return day ? `${title}, até ${formatDayMonth({ month: period.month, day })}` : `${title}, parcial`;
}

/** Período no nome do arquivo: "2026", "2026-12" ou "2026-12-parcial-ate-13". */
export function reportFilePeriod({ mode, months }: Pick<PerformanceReport, "mode" | "months">): string {
  if (mode.kind === "year") return String(mode.year);
  const { partial, cutoff } = months.at(-1)!;
  if (!partial) return periodKey(mode.period);
  const day = savedDay(cutoff);
  return `${periodKey(mode.period)}-parcial${day ? `-ate-${String(day).padStart(2, "0")}` : ""}`;
}

/** Consulta de relatório sem escrita, migração ou acesso externo. Usa somente fechamentos salvos. */
export function buildPerformanceReport(
  base: Workspace,
  clientId: string,
  scope: string,
  mode: ReportMode,
  today: CalendarDay,
): PerformanceReport {
  const client = base.clients.find(item => item.id === clientId);
  if (!client) throw Error("Selecione um cliente para gerar o relatório.");
  const market = base.marketplaces.find(item => item.id === scope && item.clientId === clientId);
  if (scope !== GENERAL && !market) throw Error("O marketplace não pertence ao cliente selecionado.");
  const records = scopedRecords(base, clientId, scope);
  const build = (rows: typeof records) => {
    if (mode.kind === "month") {
      const month = monthly(rows, mode.period, today);
      return {
        values: month.values,
        changes: month.changes,
        coverage: month.status,
        savedMonths: month.present ? 1 : 0,
        comparableCount: month.present ? 1 : 0,
        estimate: month.estimate,
        month,
      };
    }
    const annual = buildYearSummary(rows, mode.year, today);
    return {
      values: fromSummary(annual.total),
      changes: compare(fromSummary(annual.currentComparable), fromSummary(annual.previousComparable)),
      coverage: "",
      savedMonths: annual.total.count,
      comparableCount: annual.comparableCount,
      estimate: false,
      month: null,
    };
  };
  const result = build(records);
  if (!result.values.revenue)
    throw Error(
      mode.kind === "month"
        ? "Salve os dados deste mês antes de gerar o relatório."
        : "Não há meses salvos neste ano para gerar o relatório.",
    );
  const periods: Period[] = [];
  if (mode.kind === "year") {
    for (let month = 1; month <= 12; month++) periods.push({ year: mode.year, month });
  } else {
    let period = mode.period;
    for (let index = 0; index < 6; index++) {
      periods.unshift(period);
      period = previousPeriod(period);
    }
  }
  const markets = base.marketplaces
    .filter(
      item =>
        item.clientId === clientId &&
        (scope === GENERAL || item.id === scope) &&
        (item.kind !== "legacy" ||
          base.records.some(
            row =>
              row.marketplaceId === item.id &&
              (mode.kind === "year"
                ? row.year === mode.year
                : row.year === mode.period.year && row.month === mode.period.month),
          )),
    )
    .map(item => ({ id: item.id, name: marketplaceName(item), ...build(scopedRecords(base, clientId, item.id)) }));
  const comparison =
    mode.kind === "year"
      ? ""
      : `vs ${formatPeriodTitle(previousPeriod(mode.period))}${result.month?.estimate ? " (totais comparados pelo ritmo diário)" : ""}`;
  return {
    clientName: client.name,
    scopeName: scope === GENERAL ? "Geral da loja - todos os marketplaces" : marketplaceName(market),
    general: scope === GENERAL,
    mode,
    periodLabel: mode.kind === "year" ? `Ano de ${mode.year}` : monthTitle(result.month!),
    values: result.values,
    changes: result.changes,
    coverage: result.coverage,
    comparableCount: result.comparableCount,
    estimate: result.month?.estimate ?? false,
    comparison,
    months: periods.map(period =>
      monthly(
        records,
        period,
        today,
        mode.kind === "year" ? buildYearMonthView : undefined,
        scope === GENERAL ? oneSidedMarkets(base, clientId) : undefined,
      ),
    ),
    markets,
  };
}

export function reportEstimate(report: Pick<PerformanceReport, "estimate">, id: ReportMetricId): boolean {
  return report.estimate && PROPORTIONAL_METRICS.includes(id as MetricId);
}

export function reportMonthLabel(month: ReportMonth): string {
  return `${monthLabel(month.period.month).slice(0, 3)}${month.partial ? "*" : ""}`;
}
