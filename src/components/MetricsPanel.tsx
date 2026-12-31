import type { ReactNode } from "react";
import type { MonthProjection } from "../domain/projection";
import { ProjectionSummary } from "./ProjectionSummary";
import { useId, useState, type CSSProperties } from "react";
import { EMPTY_VALUE, formatMetric, formatMetricWithShare, formatVariation } from "../domain/format";
import {
  ADS_TREND_HELP,
  adsTrendReason,
  METRIC_ORDER,
  PROPORTIONAL_METRICS,
  computeDailyMetrics,
  variationTone,
  type MetricChanges,
  type MetricId,
  type MetricValue,
  type MonthView,
  type UndefinedReason,
  type Variation,
} from "../domain/metrics";
import {
  countedDays,
  daysInMonth,
  formatDayMonth,
  formatPeriodSentence,
  formatPeriodTitle,
  type CalendarDay,
  type PeriodStatus,
} from "../domain/period";
import { indicatorLabel } from "../ui/indicators";
import { adsPerPairMath, changeMath, perDayMath, roasMath, ticketMath } from "../ui/realMath";
import { count } from "../ui/texts";
import { useMetricLayout } from "../ui/useMetricLayout";
import { ActionNote } from "./ActionNote";
import { HelpIcon } from "./Icons";
import { AnimatedValue } from "./AnimatedValue";
import { MetricTrend } from "./MetricTrend";
import { ticketFromMetrics, TICKET_HELP } from "../domain/ticket";

type MetricMeta = {
  caption: string;
  accent: "mint" | "lavender";
};

const META: Readonly<Record<MetricId, MetricMeta>> = {
  pairs: { caption: "No mês", accent: "mint" },
  revenue: { caption: "No mês", accent: "lavender" },
  avgPerDay: { caption: "Pares ÷ dias do mês", accent: "mint" },
  ads: { caption: "No mês", accent: "lavender" },
  roas: { caption: "Faturamento ÷ Ads", accent: "lavender" },
  adsPerPair: { caption: "Gasto em Ads ÷ pares", accent: "lavender" },
};

const UNDEFINED_CAPTION: Readonly<Record<UndefinedReason, string>> = {
  noAds: "Sem investimento para calcular",
  noPairs: "Sem pares para calcular",
  noDays: "Nenhum dia encerrado ainda",
  mixedCutoff: "Canais com datas de corte diferentes",
  aheadCutoff: "Data de corte posterior a ontem",
};

/** Legenda e ajuda da média: o divisor é a data de corte salva no lançamento. */
function averageTexts(view: MonthView, today: CalendarDay, status: PeriodStatus) {
  const cut = view.cutoff;
  const days = cut === null ? countedDays(view.period, today) : (cut.days ?? 0);
  const monthText = formatPeriodSentence(view.period);
  const lastDay = formatDayMonth({ day: Math.max(days, 1), month: view.period.month });
  if (status === "future") {
    return {
      caption: "Mês ainda não começou",
      help: `${monthText.charAt(0).toUpperCase()}${monthText.slice(1)} ainda não começou, então não há dias para dividir.`,
    };
  }
  if (cut?.kind === "mixed") {
    return {
      caption: UNDEFINED_CAPTION.mixedCutoff,
      help: "Os canais deste mês foram salvos com datas de corte diferentes, então não existe um número único de dias para dividir. Atualize todos os canais com a mesma data.",
    };
  }
  if (cut?.kind === "ahead") {
    return {
      caption: UNDEFINED_CAPTION.aheadCutoff,
      help: "Confira a data do computador e o dia até o qual os totais foram registrados.",
    };
  }
  if (status === "current") {
    if (days === 0) {
      return {
        caption: UNDEFINED_CAPTION.noDays,
        help: "Hoje é o primeiro dia do mês. A média aparece amanhã, contando o dia de hoje.",
      };
    }
    const source =
      cut === null || cut.kind === "assumed"
        ? "até ontem, porque o lançamento não tem data de corte salva"
        : `até ${lastDay}, a data de corte salva com os totais`;
    return {
      caption: `Pares ÷ ${days} ${days === 1 ? "dia" : "dias"} (até ${lastDay})`,
      help: `Pares vendidos ÷ ${days} ${days === 1 ? "dia" : "dias"}, de 1 a ${days} de ${monthText}. Os dias vão ${source}. Hoje ainda não terminou e não entra. Meses anteriores usam todos os dias do mês.`,
    };
  }
  if (cut?.kind === "incomplete") {
    return {
      caption: `Pares ÷ ${count(days, "dia", "dias")} (até ${lastDay})`,
      help: `Pares vendidos ÷ ${count(days, "dia", "dias")}: ${monthText} foi salvo com totais só até ${lastDay}. Atualize com o fechamento do mês para usar todos os dias.`,
    };
  }
  return {
    caption: `Pares ÷ ${days} dias`,
    help: `Pares vendidos ÷ ${days} dias de ${monthText}.`,
  };
}

/** Avisos de corte que se resolvem lançando os totais de novo. */
const UPDATABLE = new Set(["stale", "assumed", "incomplete", "mixed"]);

/** Aviso sobre a data de corte quando ela muda a leitura dos números. */
function cutoffNotice(view: MonthView, today: CalendarDay, detail: string | null): string | null {
  const cut = view.cutoff;
  if (cut === null) return null;
  const saved = cut.days ? formatDayMonth({ day: cut.days, month: view.period.month }) : "";
  const closed = countedDays(view.period, today);
  switch (cut.kind) {
    case "stale":
      return `Totais salvos até ${saved}. Já há ${closed} dias encerrados: atualize os acumulados para incluir os dias seguintes. Até lá, média, projeção e teto usam ${cut.days} ${cut.days === 1 ? "dia" : "dias"}.`;
    case "assumed":
      return closed > 0
        ? `Lançamento sem data de corte salva: os cálculos supõem totais até ontem (${formatDayMonth({ day: closed, month: view.period.month })}). Ao atualizar o mês, a data fica registrada.`
        : null;
    case "incomplete":
      return `Totais salvos só até ${saved}. Atualize com o fechamento do mês para comparar o mês inteiro.`;
    case "mixed":
      return `Canais com datas de corte diferentes${detail ? ` (${detail})` : ""}. Média, projeção e comparação proporcional ficam ocultas até todos os canais terem a mesma data.`;
    case "ahead":
      return "Há totais salvos com data de corte posterior a ontem. Confira a data do computador e a data dos lançamentos para voltar a ver a média e a projeção.";
    default:
      return null;
  }
}

/** As contas de cada cartão com os números salvos do mês. */
function metricMath(view: MonthView, previousText: string): Record<MetricId, readonly string[]> {
  const { record } = view;
  const days = view.cutoff?.days ?? 0;
  const change = (id: MetricId) => {
    const math = changeMath(view, id);
    return math && `Contra ${previousText}: ${math}`;
  };
  const lines = (...items: (string | null | false)[]) => items.filter((item): item is string => Boolean(item));
  if (!record) return { pairs: [], revenue: [], avgPerDay: [], ads: [], roas: [], adsPerPair: [] };
  const { pairsSold: pairs, revenueCents: revenue, adsSpendCents: ads } = record;
  const ticket = ticketMath(revenue, pairs);
  return {
    pairs: lines(change("pairs")),
    revenue: lines(perDayMath("revenue", revenue, days), ticket && `Ticket: ${ticket}`, change("revenue")),
    avgPerDay: lines(perDayMath("pairs", pairs, days), change("avgPerDay")),
    ads: lines(perDayMath("ads", ads, days), change("ads")),
    roas: lines(roasMath(revenue, ads), change("roas")),
    adsPerPair: lines(adsPerPairMath(ads, pairs), change("adsPerPair")),
  };
}

type Props = {
  budgetSlot?: ReactNode;
  /** Na visão geral com datas diferentes: "Shopee até 03/11 · Mercado Livre sem data". */
  cutoffDetail?: string | null;
  projection: MonthProjection | null;
  view: MonthView;
  today: CalendarDay;
  status: PeriodStatus;
  previousStatus: PeriodStatus;
  /** Presente quando o mês foi aberto pelo histórico: devolve a pessoa à linha de onde saiu. */
  onBackToHistory?: (() => void) | undefined;
  /** Leva ao lançamento do mês aberto. */
  onFill?: (() => void) | undefined;
};

export function MetricsPanel({
  view,
  projection,
  today,
  status,
  previousStatus,
  budgetSlot,
  cutoffDetail = null,
  onBackToHistory,
  onFill,
}: Props) {
  const previousText = formatPeriodSentence(view.previousPeriod);
  const average = averageTexts(view, today, status);
  const notice = cutoffNotice(view, today, cutoffDetail);
  const daily = view.record ? computeDailyMetrics(view.record, today) : null;
  const dailyDays = view.cutoff?.days;
  const dailyHelp =
    dailyDays && dailyDays > 0
      ? `O total salvo é dividido por ${dailyDays} ${dailyDays === 1 ? "dia" : "dias"}, conforme a data de corte do lançamento. O valor é arredondado para centavos somente na exibição.`
      : "As médias usam os mesmos dias da média de pares. Confira a data de corte para ter um intervalo válido.";
  const { comparison } = view;
  // "setembro de 2026 proporcional a 26 dos 30 dias": base das variações estimadas.
  const proportionalText =
    comparison.kind === "proportional" && comparison.days && comparison.previousDays
      ? `${previousText} proporcional a ${comparison.days} dos ${comparison.previousDays} dias${comparison.previousDays < daysInMonth(view.previousPeriod) ? " salvos" : ""}`
      : null;

  const help: Record<MetricId, string> = {
    pairs: "Pares vendidos que você lançou neste mês. Na Visão geral, é a soma dos marketplaces.",
    revenue: `Média diária de faturamento. ${dailyHelp} ${TICKET_HELP}`,
    ads: `Média diária de gasto em Ads. ${dailyHelp} ${ADS_TREND_HELP}`,
    avgPerDay: average.help,
    roas: "Faturamento total ÷ gasto em Ads, ambos informados por você. Inclui vendas orgânicas e patrocinadas. Não mede a receita atribuída exclusivamente aos anúncios nem o lucro.",
    adsPerPair: "Gasto em Ads ÷ pares vendidos. Não inclui custo do produto nem outras despesas.",
  };
  const math = metricMath(view, previousText);

  const values = METRIC_ORDER.map(id => (view.metrics ? formatMetricWithShare(id, view.metrics[id]) : EMPTY_VALUE));
  const variations = METRIC_ORDER.map(id => {
    const variation = view.variations?.[id];
    return variation?.available ? formatVariation(variation.tenthsOfPercent) : "";
  });
  const { ref, layout } = useMetricLayout<HTMLDListElement>([...values, ...variations].join("|"));

  const gridStyle = {
    "--metric-columns": layout.columns,
    "--metric-value-size": `${layout.fontSize}px`,
  } as CSSProperties;

  return (
    <section className="panel metrics-panel" aria-labelledby="painel-titulo">
      <div className="metrics-heading">
        <h2 id="painel-titulo" className="panel-title" tabIndex={-1}>
          Mês de Referência: {formatPeriodTitle(view.period)}
        </h2>
        {status === "current" && <span className="badge badge--current">Em andamento</span>}
        {status === "future" && <span className="badge badge--future">Período futuro</span>}
        {onBackToHistory && (
          <button type="button" className="btn-link metrics-back" onClick={onBackToHistory}>
            Voltar ao histórico
          </button>
        )}
      </div>
      <p className="panel-context">
        <PanelContext
          view={view}
          previousText={previousText}
          proportionalText={proportionalText}
          incomplete={status !== "past" || previousStatus !== "past"}
          status={status}
        />
      </p>
      {onFill && view.record === null && status !== "future" && (
        <ActionNote actions={[{ label: "Lançar este mês", run: onFill }]}>
          Os indicadores aparecem depois do primeiro lançamento.
        </ActionNote>
      )}
      {notice && <p className="cutoff-note">{notice}</p>}
      {notice && onFill && view.cutoff && UPDATABLE.has(view.cutoff.kind) && (
        <div className="action-note">
          <button type="button" className="btn-link" onClick={onFill}>
            Atualizar totais
          </button>
        </div>
      )}
      <hr className="divider" />
      <dl
        ref={ref}
        className="metrics"
        style={gridStyle}
        data-variation-layout={layout.variationInline ? "inline" : "stacked"}
      >
        {METRIC_ORDER.map(id => (
          <Metric
            key={id}
            id={id}
            metric={view.metrics ? view.metrics[id] : null}
            variation={view.variations ? view.variations[id] : null}
            changes={view.variations}
            previousText={previousText}
            estimate={PROPORTIONAL_METRICS.includes(id) ? proportionalText : null}
            help={help[id]}
            math={math[id]}
            changeMath={changeMath(view, id)}
            caption={id === "avgPerDay" ? average.caption : undefined}
            daily={id === "revenue" || id === "ads" ? (daily?.[id] ?? null) : undefined}
            ticket={id === "revenue" ? ticketFromMetrics(view.metrics) : undefined}
          />
        ))}
      </dl>
      <ProjectionSummary projection={projection} />
      {budgetSlot}
    </section>
  );
}

function PanelContext({
  view,
  previousText,
  proportionalText,
  incomplete,
  status,
}: {
  view: MonthView;
  previousText: string;
  proportionalText: string | null;
  incomplete: boolean;
  status: PeriodStatus;
}) {
  if (view.record === null) {
    return (
      <>
        <strong>Sem dados para este mês.</strong>
      </>
    );
  }
  if (view.previousRecord === null) {
    return <>Sem comparação: {previousText} não tem dados salvos.</>;
  }
  if (view.comparison.kind === "proportional") {
    const { days } = view.comparison;
    if (days === null || view.comparison.previousDays === null) {
      if (view.cutoff?.kind === "ahead" || view.previousCutoff?.kind === "ahead") {
        return <>A comparação proporcional está indisponível enquanto houver uma data de corte posterior a ontem.</>;
      }
      return (
        <>
          Canais com datas de corte diferentes: pares, faturamento e Ads não são comparados com {previousText}. Retorno
          s/ Ads e Ads por par comparam direto.
        </>
      );
    }
    const through = formatDayMonth({ day: Math.max(days, 1), month: view.period.month });
    return proportionalText ? (
      <>
        {status === "current" ? "Mês em andamento" : "Totais parciais"} até {through}, contra {proportionalText} (≈).
      </>
    ) : (
      <>
        Mês em andamento: ainda não há dia encerrado para comparar os totais. Retorno s/ Ads e Ads por par comparam com{" "}
        {previousText}.
      </>
    );
  }
  return (
    <>
      Variações em relação a {previousText}.
      {incomplete && " A comparação usa os totais cadastrados e pode envolver um mês ainda incompleto."}
    </>
  );
}

type MetricProps = {
  id: MetricId;
  metric: MetricValue | null;
  variation: Variation | null;
  changes: MetricChanges | null;
  previousText: string;
  estimate: string | null;
  help: string;
  /** As contas deste cartão com os números do mês; vazio sem lançamento. */
  math: readonly string[];
  changeMath: string | null;
  /** Legenda própria (a da média depende do dia); sem ela, usa a fixa do indicador. */
  caption: string | undefined;
  daily?: MetricValue | null;
  ticket?: MetricValue | null;
};

function Metric({
  id,
  metric,
  variation,
  changes,
  previousText,
  estimate,
  help,
  math,
  changeMath,
  caption,
  daily,
  ticket,
}: MetricProps) {
  // O Retorno s/ Ads leva o peso do Ads ao lado: "12,82x (7,8%)".
  const share = metric ? formatMetricWithShare(id, metric).slice(formatMetric(id, metric).length).trim() : "";
  const meta = META[id];
  const label = indicatorLabel(id);
  const adsChange = id === "ads" && variation?.available ? variation.tenthsOfPercent : 0n;
  const helpId = useId();
  const [helpOpen, setHelpOpen] = useState(false);
  const undefinedReason = metric && !metric.defined ? metric.reason : null;
  const empty = metric === null || undefinedReason !== null;

  return (
    <div className="metric" data-metric>
      <dt className="metric__label">
        <span>{label}</span>
        <button
          type="button"
          className="help-toggle"
          aria-expanded={helpOpen}
          aria-controls={helpId}
          onClick={() => setHelpOpen(open => !open)}
          onKeyDown={event => {
            if (event.key === "Escape" && helpOpen) {
              event.stopPropagation();
              setHelpOpen(false);
            }
          }}
        >
          <HelpIcon />
          <span className="sr-only">Como é calculado: {label}</span>
        </button>
      </dt>
      <dd className="metric__value-group">
        <span
          data-metric-value
          className={`metric__value ${empty ? "metric__value--empty" : `metric__value--${meta.accent}`}`}
        >
          <AnimatedValue id={id} value={metric} />
          {share && (
            <small className="metric__share" title="Ads em % do faturamento">
              {share}
            </small>
          )}
        </span>
        {metric === null && <span className="sr-only">sem dados</span>}
        {variation?.available && (
          <MetricTrend
            id={id}
            change={variation}
            changes={changes}
            comparison={`vs ${estimate ?? previousText}`}
            estimate={estimate !== null}
            math={changeMath}
          />
        )}
        {adsChange !== 0n && (
          <span className={`metric__reason variation--${variationTone("ads", adsChange, changes)}`} aria-hidden="true">
            {adsTrendReason(adsChange, changes)}
          </span>
        )}
      </dd>
      <dd className="metric__caption">
        {caption ?? (undefinedReason ? UNDEFINED_CAPTION[undefinedReason] : meta.caption)}
        {daily !== undefined && (
          <span className="metric__daily" data-daily-metric={id}>
            <span>Média/dia</span>
            <strong>
              <AnimatedValue id={id} value={daily} />
            </strong>
            {daily === null && <span className="sr-only">sem dados salvos</span>}
            {daily && !daily.defined && <span className="metric__daily-reason">{UNDEFINED_CAPTION[daily.reason]}</span>}
          </span>
        )}
        {ticket !== undefined && (
          <span className="metric__daily metric__ticket" data-ticket-per-pair>
            <span>Ticket médio por par</span>
            <strong>
              <AnimatedValue id="revenue" value={ticket} />
            </strong>
            {ticket && !ticket.defined && <span className="metric__daily-reason">Sem pares para calcular</span>}
          </span>
        )}
      </dd>
      {/* Região viva sempre presente: o texto é inserido ao abrir e o leitor de tela o anuncia. */}
      <dd>
        <div id={helpId} role="status">
          {helpOpen && (
            <p className="metric__help">
              {math.map(line => (
                <span key={line} className="help-math">
                  {line}
                </span>
              ))}
              {help}
            </p>
          )}
        </div>
      </dd>
    </div>
  );
}
