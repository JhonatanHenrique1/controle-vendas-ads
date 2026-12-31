import { formatAverage, formatMoneyRatio, formatShare } from "../domain/format";
import type { MetricChanges, MetricValue } from "../domain/metrics";
import type { MonthlyAverage } from "../domain/monthWindow";
import type { Ratio } from "../domain/ratio";
import {
  compareIndicators,
  DAILY_INDICATORS,
  MAIN_INDICATORS,
  RATIOS,
  storeMetric,
  type StoreIndicatorId,
  type StoreSummary,
  type StoreWindows,
  type WindowBasis,
  type YearComparison,
} from "../ui/storeComparison";
import { count } from "../ui/texts";
import { valueChangeMath } from "../ui/realMath";
import { ActionNote } from "./ActionNote";
import { AnimatedValue } from "./AnimatedValue";
import { HelpNote } from "./HelpNote";
import { MetricTrend } from "./MetricTrend";

type Props = {
  /** Todas as lojas escolhidas; a variação usa só as de `windows` ou `year`. */
  summary: StoreSummary;
  windows: StoreWindows;
  /** Presente nos intervalos comparados ano contra ano. */
  year: YearComparison | null;
  comparison: string;
  storeNames: ReadonlyMap<string, string>;
  /** Totais por mês encerrado; `null` num mês só ou em dias. */
  perMonth: MonthlyAverage | null;
  /** Meses da janela de 3, 6 ou 12 meses; `null` nos outros intervalos. */
  windowSize: number | null;
  /** Por que não há variação contra o período anterior, ou como ela foi estimada. */
  priorNote: string | null;
  coverageText: string;
  /** O que fazer quando não há números no intervalo. */
  coverageAction?: { readonly label: string; readonly run: () => void } | null;
};

export function StoreTotals({
  summary,
  windows,
  year,
  comparison,
  storeNames,
  perMonth,
  windowSize,
  priorNote,
  coverageText,
  coverageAction = null,
}: Props) {
  const { changes, items, basis } = compareIndicators(windows, year, windowSize);
  const hasOutside = windows.onlyCurrent.length + windows.onlyPrevious.length > 0;
  // Com um lançamento só, a média por marketplace repetiria o total.
  const perStore = summary.rows.size > 1;
  const hasDailyBasis = Boolean(summary.rows.size && (summary.commonDays || summary.dailyStoreCount));
  const card = (id: StoreIndicatorId) => {
    const item = items.find(entry => entry.id === id)!;
    const value = storeMetric(summary.totals, id);
    // A base comparável só ajuda quando difere do total e da média por mês, que já estão no cartão.
    const monthly = perMonth && (id === "revenue" || id === "ads" || id === "pairs") ? perMonth[id] : null;
    const ownBase =
      hasOutside && ![value?.defined ? value.value : null, monthly].some(shown => sameRatio(shown, item.currentValue));
    return (
      <div className="total-card" key={id}>
        <dt>{item.label}</dt>
        <dd className="total-card__value">
          <AnimatedValue id={item.unit} value={value} />
          {id === "roas" && <AdsShare roas={value} />}
        </dd>
        <IndicatorTrend
          item={item}
          changes={changes}
          comparison={comparison}
          year={year}
          basis={basis}
          ownBase={ownBase}
        />
        {id === "ticketPerPair" && <dd className="total-card__note">Faturamento total ÷ pares totais</dd>}
        {perMonth && <PerMonth id={id} average={perMonth} />}
        {perStore && !RATIOS.includes(id) && <StoreAverage item={item} averages={summary.averages} />}
      </div>
    );
  };
  return (
    <section className="panel store-totals" aria-labelledby="lojas-indicadores">
      <div className="weekly-section-heading">
        <div className="help-row">
          <h2 className="panel-title" id="lojas-indicadores">
            Totais e médias
          </h2>
          <HelpNote label="Como ler os totais e as médias">
            {year &&
              `Comparação ${year.year} × ${year.year - 1}: somente lojas e meses presentes nos dois anos, até o corte de cada lançamento. ≈ indica estimativa proporcional do mês anterior ao mesmo corte. Meses ausentes ficam fora da comparação. `}
            Os totais incluem todos os lançamentos do intervalo escolhido. Retorno s/ Ads e Ads por par do grupo são
            calculados pelos totais
            {perStore &&
              " e não têm média por marketplace. Nos outros indicadores, a média considera apenas marketplaces com lançamento e valor disponível"}
            .{hasDailyBasis && ` ${coverageText}`}
          </HelpNote>
        </div>
        <div className="badges">
          <span
            className="badge"
            title="A variação usa só as lojas com lançamento nos dois períodos. Os totais incluem todas as lojas escolhidas."
          >
            Variação: mesmas lojas
          </span>
          <span className="badge">{summary.rows.size} com lançamento</span>
        </div>
      </div>
      <dl className="totals-main">{MAIN_INDICATORS.map(card)}</dl>
      <dl className="totals-daily" aria-label="Médias operacionais">
        {DAILY_INDICATORS.map(card)}
      </dl>
      {priorNote && <p className="form-hint">{priorNote}</p>}

      {!year && hasOutside && <OutsideStores windows={windows} storeNames={storeNames} />}
      {!hasDailyBasis && <ActionNote actions={coverageAction ? [coverageAction] : []}>{coverageText}</ActionNote>}
    </section>
  );
}

type Item = ReturnType<typeof compareIndicators>["items"][number];

const sameRatio = (shown: Ratio | null, metric: MetricValue | null) =>
  shown !== null && metric?.defined === true && shown.num * metric.value.den === metric.value.num * shown.den;

function baselineLabel(year: YearComparison | null, proportional: boolean, basis: WindowBasis): string {
  if (year) return `${year.year - 1}, mesmo intervalo`;
  if (basis.kind !== "same") {
    const months = `(${basis.previous} de ${basis.size} meses)`;
    return proportional
      ? `Período anterior, ${basis.kind === "perDay" ? "média/dia" : "média/mês"} ${months}`
      : `Período anterior ${months}`;
  }
  return proportional ? "Período anterior, média/dia" : "Período anterior";
}

/** Variação do indicador e os valores de que ela saiu. */
function IndicatorTrend({
  item,
  changes,
  comparison,
  year,
  basis,
  ownBase,
}: {
  item: Item;
  changes: MetricChanges;
  comparison: string;
  year: YearComparison | null;
  basis: WindowBasis;
  ownBase: boolean;
}) {
  const { unit } = item;
  // Sem valor anterior não há base para mostrar; o motivo aparece uma vez, abaixo dos totais.
  const hasPrior = item.priorValue !== null;
  return (
    <dd className="total-card__note">
      <MetricTrend
        id={unit}
        change={item.trend}
        changes={changes}
        comparison={comparison}
        revenue={item.revenueTrend}
        estimate={item.estimate}
        math={valueChangeMath(
          item.proportional && unit === "pairs" ? "avgPerDay" : unit,
          item.currentValue,
          item.priorValue,
          item.trend,
        )}
      />
      {hasPrior && (
        <span className="comparison-baseline">
          {baselineLabel(year, item.proportional, basis)}: <AnimatedValue id={unit} value={item.priorValue} />
        </span>
      )}
      {hasPrior && year && (
        <span className="comparison-baseline">
          Base comparável {year.year}: <AnimatedValue id={unit} value={item.currentValue} />
        </span>
      )}
      {hasPrior && !year && ownBase && (
        <span className="comparison-baseline">
          Base comparável: <AnimatedValue id={unit} value={item.currentValue} />
        </span>
      )}
    </dd>
  );
}

/** O peso do Ads no faturamento é o mesmo retorno visto do outro lado. */
function AdsShare({ roas }: { roas: MetricValue | null }) {
  if (!roas?.defined || roas.value.num <= 0n) return null;
  return (
    <small className="metric__share" title="Ads em % do faturamento">
      ({formatShare({ num: roas.value.den, den: roas.value.num })})
    </small>
  );
}

function PerMonth({ id, average }: { id: StoreIndicatorId; average: MonthlyAverage }) {
  if (id !== "revenue" && id !== "ads" && id !== "pairs") return null;
  return (
    <dd
      className="total-card__note"
      title={average.skippedInProgress ? "O mês em andamento fica fora desta média." : undefined}
    >
      Média/mês (
      {average.skippedInProgress
        ? count(average.months, "mês fechado", "meses fechados")
        : count(average.months, "mês", "meses")}
      ) <strong>{id === "pairs" ? formatAverage(average.pairs) : formatMoneyRatio(average[id])}</strong>
    </dd>
  );
}

function StoreAverage({ item: { id, unit }, averages }: { item: Item; averages: StoreSummary["averages"] }) {
  const mean = id === "ticketPerPair" ? null : averages?.[id];
  return (
    <dd className="total-card__note">
      Média por marketplace{" "}
      <strong>
        {id === "pairs" && mean?.defined ? formatAverage(mean.value) : <AnimatedValue id={unit} value={mean ?? null} />}
      </strong>
    </dd>
  );
}

function OutsideStores({ windows, storeNames }: { windows: StoreWindows; storeNames: ReadonlyMap<string, string> }) {
  const { common, onlyCurrent, onlyPrevious } = windows;
  const total = common.size + onlyCurrent.length + onlyPrevious.length;
  const namesOf = (ids: readonly string[]) => ids.map(id => storeNames.get(id) ?? id).join(", ");
  return (
    <p className="form-hint" data-testid="lojas-fora-da-variacao">
      <strong>
        Variação calculada só com lojas lançadas nos dois períodos: {common.size} de {total}.
      </strong>
      {onlyCurrent.length > 0 && ` Sem lançamento no período anterior: ${namesOf(onlyCurrent)}.`}
      {onlyPrevious.length > 0 && ` Sem lançamento no período atual: ${namesOf(onlyPrevious)}.`} Os totais acima incluem
      todas as lojas selecionadas.
    </p>
  );
}
