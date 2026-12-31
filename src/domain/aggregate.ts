import type { DailyMetrics, MetricValue, MonthMetrics } from "./metrics";
import { recordCutoff } from "./cutoff";
import { periodKey, type CalendarDay } from "./period";
import { ratio } from "./ratio";
import type { MonthlyRecord } from "./record";

export type PeriodSummary = {
  readonly count: number;
  readonly days: number;
  readonly metrics: MonthMetrics | null;
  readonly hasUncountedMonths: boolean;
};

/** Média ponderada pelos dias salvos dos meses incluídos no resumo. */
export function summarizeDailyMoney(summary: PeriodSummary): Pick<DailyMetrics, "revenue" | "ads"> | null {
  if (!summary.metrics) return null;
  const daily = (metric: MetricValue): MetricValue => {
    if (!metric.defined || summary.days === 0 || summary.hasUncountedMonths)
      return { defined: false, reason: "noDays" };
    return { defined: true, value: ratio(metric.value.num, metric.value.den * BigInt(summary.days)) };
  };
  return { revenue: daily(summary.metrics.revenue), ads: daily(summary.metrics.ads) };
}

function defined(numerator: bigint, denominator: number | bigint = 1n): MetricValue {
  return { defined: true, value: ratio(numerator, denominator) };
}

/**
 * Resume os registros já isolados do cliente ativo. Chaves sem registro (por exemplo,
 * mês excluído) são ignoradas. Soma os totais brutos, nunca as razões arredondadas.
 * A seleção e os indicadores são somente de consulta; não alteram a base persistida.
 */
export function summarizePeriods(
  records: readonly MonthlyRecord[],
  selectedKeys: ReadonlySet<string>,
  today: CalendarDay,
): PeriodSummary {
  let count = 0;
  let days = 0;
  let hasUncountedMonths = false;
  let pairs = 0n;
  let revenueCents = 0n;
  let adsSpendCents = 0n;

  for (const record of records) {
    if (!selectedKeys.has(periodKey(record))) continue;
    count += 1;
    // Dias da data de corte de cada mês; consolidado com datas diferentes não tem divisor.
    const monthDays = recordCutoff(record, today).days ?? 0;
    days += monthDays;
    hasUncountedMonths ||= monthDays === 0;
    // Cada registro é um inteiro seguro; a soma de muitos registros pode deixar de ser.
    pairs += BigInt(record.pairsSold);
    revenueCents += BigInt(record.revenueCents);
    adsSpendCents += BigInt(record.adsSpendCents);
  }

  if (count === 0) return { count, days, metrics: null, hasUncountedMonths };

  const metrics: MonthMetrics = {
    pairs: defined(pairs),
    revenue: defined(revenueCents),
    ads: defined(adsSpendCents),
    roas: adsSpendCents > 0n ? defined(revenueCents, adsSpendCents) : { defined: false, reason: "noAds" },
    adsPerPair: pairs > 0n ? defined(adsSpendCents, pairs) : { defined: false, reason: "noPairs" },
    // Incluir pares de um mês futuro e dividir somente pelos dias dos meses passados
    // inflaria a média. Mantém os totais e suspende apenas essa divisão nesse caso.
    avgPerDay: days > 0 && !hasUncountedMonths ? defined(pairs, days) : { defined: false, reason: "noDays" },
  };

  return { count, days, metrics, hasUncountedMonths };
}
