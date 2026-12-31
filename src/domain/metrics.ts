import { recordCutoff, type Cutoff } from "./cutoff";
import { comparePeriods, countedDays, daysInMonth, previousPeriod, type CalendarDay, type Period } from "./period";
import { ratio, roundScaled, type Ratio } from "./ratio";
import { findRecord, type MonthlyRecord } from "./record";

/** "roas" é o identificador interno de faturamento ÷ Ads; nas telas e relatórios aparece como Retorno s/ Ads. */
export type MetricId = "pairs" | "revenue" | "avgPerDay" | "ads" | "roas" | "adsPerPair";

/** Ordem da grade: linha 1 (pares, faturamento, média), linha 2 (Ads, Retorno s/ Ads, Ads por par). */
export const METRIC_ORDER: readonly MetricId[] = ["pairs", "revenue", "avgPerDay", "ads", "roas", "adsPerPair"];

/**
 * noDays: mês futuro, ou mês em andamento no dia 1º (nenhum dia encerrado ainda).
 * mixedCutoff: consolidado de canais salvos com datas de corte diferentes.
 */
export type UndefinedReason = "noAds" | "noPairs" | "noDays" | "mixedCutoff" | "aheadCutoff";

/**
 * Valor exato do indicador, ou indefinido quando a divisão não existe.
 * Unidades: pares; centavos (faturamento, Ads, Ads por par); pares/dia; Retorno s/ Ads adimensional.
 */
export type MetricValue =
  { readonly defined: true; readonly value: Ratio } | { readonly defined: false; readonly reason: UndefinedReason };

export type MonthMetrics = Readonly<Record<MetricId, MetricValue>>;
export type DailyMetrics = Readonly<Record<"pairs" | "revenue" | "ads", MetricValue>>;

function defined(value: Ratio): MetricValue {
  return { defined: true, value };
}

function notDefined(reason: UndefinedReason): MetricValue {
  return { defined: false, reason };
}

/** Todas as médias diárias usam o mesmo intervalo salvo, com frações exatas. */
export function computeDailyMetrics(record: MonthlyRecord, today: CalendarDay): DailyMetrics {
  const { days, kind } = recordCutoff(record, today);
  if (days === null || days === 0) {
    const reason = days === 0 ? "noDays" : kind === "ahead" ? "aheadCutoff" : "mixedCutoff";
    const unavailable = notDefined(reason);
    return { pairs: unavailable, revenue: unavailable, ads: unavailable };
  }
  return {
    pairs: defined(ratio(record.pairsSold, days)),
    revenue: defined(ratio(record.revenueCents, days)),
    ads: defined(ratio(record.adsSpendCents, days)),
  };
}

/** A média divide pelos dias da data de corte do lançamento (ver `recordCutoff`). */
export function computeMetrics(record: MonthlyRecord, today: CalendarDay): MonthMetrics {
  const daily = computeDailyMetrics(record, today);
  return {
    pairs: defined(ratio(record.pairsSold)),
    revenue: defined(ratio(record.revenueCents)),
    avgPerDay: daily.pairs,
    ads: defined(ratio(record.adsSpendCents)),
    roas: record.adsSpendCents > 0 ? defined(ratio(record.revenueCents, record.adsSpendCents)) : notDefined("noAds"),
    adsPerPair: record.pairsSold > 0 ? defined(ratio(record.adsSpendCents, record.pairsSold)) : notDefined("noPairs"),
  };
}

/** noDays: mês em andamento no dia 1º, sem dia encerrado para a comparação proporcional. */
export type VariationUnavailableReason =
  "noPrevious" | "undefinedMetric" | "previousZero" | "noDays" | "mixedCutoff" | "aheadCutoff";

/** Variação em décimos de ponto percentual já arredondados (42 = 4,2%). */
export type Variation =
  | { readonly available: true; readonly tenthsOfPercent: bigint }
  | { readonly available: false; readonly reason: VariationUnavailableReason };

/**
 * ((atual − anterior) / anterior) × 100, calculado sobre os valores não arredondados.
 * Com atual = a/b e anterior = c/d: (a·d − c·b) × 100 / (c·b), em inteiros exatos.
 */
export function computeVariation(current: MetricValue, previous: MetricValue | null): Variation {
  if (previous === null) return { available: false, reason: "noPrevious" };
  if (!current.defined || !previous.defined) {
    return { available: false, reason: "undefinedMetric" };
  }
  const { num: a, den: b } = current.value;
  const { num: c, den: d } = previous.value;
  if (c === 0n) return { available: false, reason: "previousZero" };
  // ×100 vira percentual e ×10 guarda uma casa decimal: 3 dígitos de escala.
  const tenthsOfPercent = roundScaled(ratio(a * d - c * b, c * b), 3);
  return { available: true, tenthsOfPercent };
}

export type Tone = "favorable" | "unfavorable" | "neutral";

/** Direção desejada de cada indicador. Gasto em Ads não é bom nem ruim por si só. */
const HIGHER_IS: Readonly<Record<MetricId, "better" | "worse" | "neutral">> = {
  pairs: "better",
  revenue: "better",
  avgPerDay: "better",
  ads: "neutral",
  roas: "better",
  adsPerPair: "worse",
};

export type MetricChanges = Readonly<Partial<Record<MetricId, Variation>>>;

export function compareMetrics(current: MonthMetrics | null, previous: MonthMetrics | null): MetricChanges | null {
  if (!current || !previous) return null;
  return Object.fromEntries(METRIC_ORDER.map(id => [id, computeVariation(current[id], previous[id])]));
}
export const ADS_TREND_HELP =
  "A cor do gasto em Ads considera Retorno s/ Ads e Ads por par. Eficiência melhor em verde, pior em vermelho. Sinais conflitantes, estáveis ou incompletos ficam neutros.";

export function variationTone(metric: MetricId, tenthsOfPercent: bigint, changes?: MetricChanges | null): Tone {
  if (metric === "ads" && tenthsOfPercent !== 0n && changes?.roas?.available && changes.adsPerPair?.available) {
    const roas = changes.roas.tenthsOfPercent;
    const cost = changes.adsPerPair.tenthsOfPercent;
    if (roas >= 0n && cost <= 0n && (roas > 0n || cost < 0n)) return "favorable";
    if (roas <= 0n && cost >= 0n && (roas < 0n || cost > 0n)) return "unfavorable";
  }
  const direction = HIGHER_IS[metric];
  if (tenthsOfPercent === 0n || direction === "neutral") return "neutral";
  const increased = tenthsOfPercent > 0n;
  return increased === (direction === "better") ? "favorable" : "unfavorable";
}

/**
 * Motivo curto ao lado da variação do gasto em Ads. `revenueTenths` é a variação de faturamento
 * exibida na mesma tela: `changes.revenue` pode comparar mês parcial com mês inteiro.
 * Só diz que um lado variou mais quando os percentuais exibidos mostram isso; a cor também pode
 * vir só dos pares (Ads por par).
 */
export function adsReason(adsTenths: bigint, revenueTenths: bigint | null, tone: Tone): string {
  if (adsTenths === 0n) return "gasto estável";
  // Sem gasto não existe Retorno s/ Ads: o tom fica neutro por falta de dado, não por conflito.
  if (tone === "neutral" && adsTenths === -1000n) return "gasto em Ads zerado ou quase";
  if (revenueTenths === null) return "faturamento sem base para comparar";
  const spentMore = adsTenths > 0n;
  if (tone === "favorable") {
    if (!spentMore && revenueTenths >= 0n) return "gastou menos e faturou igual ou mais";
    if (revenueTenths > adsTenths)
      return spentMore ? "faturamento subiu mais que o gasto" : "gasto caiu mais que o faturamento";
    return "eficiência melhorou";
  }
  if (tone === "unfavorable") {
    if (spentMore && revenueTenths < 0n) return "gasto subiu e o faturamento caiu";
    if (revenueTenths < adsTenths)
      return spentMore ? "gasto subiu mais que o faturamento" : "faturamento caiu mais que o gasto";
    return "eficiência piorou";
  }
  return adsTenths === revenueTenths ? "gasto e faturamento variaram juntos" : "sinais mistos";
}

/** O motivo a partir das variações da tela; `revenue` só quando a exibida não é a de `changes`. */
export function adsTrendReason(
  adsTenths: bigint,
  changes?: MetricChanges | null,
  revenue: Variation | null | undefined = changes?.revenue,
): string {
  return adsReason(
    adsTenths,
    revenue?.available ? revenue.tenthsOfPercent : null,
    variationTone("ads", adsTenths, changes),
  );
}

/**
 * Totais que crescem com os dias do mês. Retorno s/ Ads e Ads por par são razões entre totais do mesmo
 * período e não dependem de quantos dias passaram.
 */
export const PROPORTIONAL_METRICS: readonly MetricId[] = ["pairs", "revenue", "ads"];

/**
 * full: dois meses encerrados e completos, comparados pelos totais.
 * proportional: mês em andamento, ou algum dos dois salvo só até uma data de corte; os totais até
 * `days` são comparados com o anterior proporcional, total × days ÷ previousDays. É uma estimativa:
 * supõe ritmo uniforme no mês anterior. `null` = canais com datas de corte diferentes.
 */
export type Comparison =
  | { readonly kind: "full" }
  | { readonly kind: "proportional"; readonly days: number | null; readonly previousDays: number | null };

export type MonthView = {
  readonly period: Period;
  readonly record: MonthlyRecord | null;
  readonly metrics: MonthMetrics | null;
  /** Mês usado como base da comparação: o anterior, salvo quando outro foi pedido. */
  readonly previousPeriod: Period;
  readonly previousRecord: MonthlyRecord | null;
  readonly variations: Readonly<Record<MetricId, Variation>> | null;
  readonly comparison: Comparison;
  /** Data de corte do mês exibido (null sem lançamento) e do anterior. */
  readonly cutoff: Cutoff | null;
  readonly previousCutoff: Cutoff | null;
};

/** Valor do mês anterior usado na comparação de um indicador. */
function comparisonBase(
  id: MetricId,
  previous: MetricValue | null,
  comparison: Comparison,
): MetricValue | "noDays" | "mixedCutoff" | null {
  if (previous === null || !previous.defined) return previous;
  if (comparison.kind === "full" || !PROPORTIONAL_METRICS.includes(id)) return previous;
  if (comparison.days === null || comparison.previousDays === null) return "mixedCutoff";
  if (comparison.days === 0 || comparison.previousDays === 0) return "noDays";
  const { num, den } = previous.value;
  return defined(ratio(num * BigInt(comparison.days), den * BigInt(comparison.previousDays)));
}

/**
 * Indicadores do mês e variações contra o mês de calendário imediatamente anterior, ou contra
 * outro mês em `before` (ex.: o mesmo mês do ano anterior), com as mesmas regras de corte.
 */
export function buildMonthView(
  records: readonly MonthlyRecord[],
  period: Period,
  today: CalendarDay,
  before: Period = previousPeriod(period),
): MonthView {
  const record = findRecord(records, period);
  const previousRecord = findRecord(records, before);
  const cutoff = record === null ? null : recordCutoff(record, today);
  const previousCutoff = previousRecord === null ? null : recordCutoff(previousRecord, today);
  const partial = (c: Cutoff | null) => c !== null && (c.kind === "incomplete" || c.days === null);
  const comparison: Comparison =
    comparePeriods(period, today) === 0 || partial(cutoff) || partial(previousCutoff)
      ? {
          kind: "proportional",
          days: cutoff === null ? countedDays(period, today) : cutoff.days,
          previousDays: previousCutoff === null ? daysInMonth(before) : previousCutoff.days,
        }
      : { kind: "full" };
  if (record === null) {
    return {
      period,
      record,
      metrics: null,
      previousPeriod: before,
      previousRecord,
      variations: null,
      comparison,
      cutoff,
      previousCutoff,
    };
  }
  const metrics = computeMetrics(record, today);
  const previousMetrics = previousRecord === null ? null : computeMetrics(previousRecord, today);
  const variations = Object.fromEntries(
    METRIC_ORDER.map(id => {
      const base = comparisonBase(id, previousMetrics === null ? null : previousMetrics[id], comparison);
      const variation: Variation =
        base === "noDays" || base === "mixedCutoff"
          ? {
              available: false,
              reason:
                base === "mixedCutoff" && (cutoff?.kind === "ahead" || previousCutoff?.kind === "ahead")
                  ? "aheadCutoff"
                  : base,
            }
          : computeVariation(metrics[id], base);
      return [id, variation];
    }),
  ) as Record<MetricId, Variation>;
  return {
    period,
    record,
    metrics,
    previousPeriod: before,
    previousRecord,
    variations,
    comparison,
    cutoff,
    previousCutoff,
  };
}
