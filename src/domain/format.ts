import type { MetricId, MetricValue } from "./metrics";
import { roundScaled, type Ratio } from "./ratio";

type DecimalString = `${number}`;

const LOCALE = "pt-BR";
export const EMPTY_VALUE = "—";

const integerFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const moneyFormat = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const moneyInputFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const oneDecimalFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const twoDecimalsFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const variationFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});

/**
 * Inteiro escalado → texto decimal exato ("403" com 1 casa → "40.3").
 * O Intl formata strings decimais sem passar por ponto flutuante.
 */
export function scaledToDecimal(value: bigint, digits: number): DecimalString {
  const negative = value < 0n;
  const digitsText = (negative ? -value : value).toString().padStart(digits + 1, "0");
  const integerPart = digitsText.slice(0, digitsText.length - digits);
  const fraction = digits > 0 ? `.${digitsText.slice(-digits)}` : "";
  return `${negative ? "-" : ""}${integerPart}${fraction}` as DecimalString;
}

export function formatPairs(pairs: number | bigint): string {
  return integerFormat.format(pairs);
}

/** Centavos → "R$ 81.250,00". */
export function formatMoney(cents: number | bigint): string {
  return moneyFormat.format(scaledToDecimal(BigInt(cents), 2));
}

/** Centavos → "81.250,00", o mesmo formato aceito pelos campos. */
export function formatMoneyInput(cents: number | bigint): string {
  return moneyInputFormat.format(scaledToDecimal(BigInt(cents), 2));
}

/** Pares por dia com uma casa: "40,3". */
export function formatAverage(value: Ratio): string {
  return oneDecimalFormat.format(scaledToDecimal(roundScaled(value, 1), 1));
}

/** Fração em centavos → dinheiro arredondado ao centavo: "R$ 8,50". */
export function formatMoneyRatio(cents: Ratio): string {
  return formatMoney(roundScaled(cents, 0));
}

/** Décimos de ponto percentual → "+4,2%", "-5,9%" ou "0,0%". */
export function formatVariation(tenthsOfPercent: bigint): string {
  return `${variationFormat.format(scaledToDecimal(tenthsOfPercent, 1))}%`;
}

/** Fração → percentual com uma casa, sem sinal: "1,1%". */
export function formatShare(share: Ratio | null): string {
  return share === null ? EMPTY_VALUE : `${oneDecimalFormat.format(scaledToDecimal(roundScaled(share, 3), 1))}%`;
}

export function formatMetric(id: MetricId, metric: MetricValue): string {
  const units = metricDisplayUnits(id, metric);
  return units === null ? EMPTY_VALUE : formatMetricUnits(id, units);
}

/**
 * Retorno s/ Ads com o peso do Ads no faturamento ao lado: "25,64x (3,9%)". São a mesma conta
 * vista dos dois lados (Ads ÷ faturamento = 1 ÷ retorno). Os outros indicadores saem como sempre.
 */
export function formatMetricWithShare(id: MetricId, metric: MetricValue): string {
  const text = formatMetric(id, metric);
  if (id !== "roas" || !metric.defined || metric.value.num <= 0n) return text;
  return `${text} (${formatShare({ num: metric.value.den, den: metric.value.num })})`;
}

/** Unidade exata exibida: centavos, pares, décimos de pares/dia ou centésimos de Retorno s/ Ads. */
export function metricDisplayUnits(id: MetricId, metric: MetricValue): bigint | null {
  return metric.defined ? roundScaled(metric.value, id === "avgPerDay" ? 1 : id === "roas" ? 2 : 0) : null;
}

export function formatMetricUnits(id: MetricId, units: bigint): string {
  switch (id) {
    case "pairs":
      return formatPairs(units);
    case "revenue":
    case "ads":
    case "adsPerPair":
      return formatMoney(units);
    case "avgPerDay":
      return oneDecimalFormat.format(scaledToDecimal(units, 1));
    case "roas":
      return `${twoDecimalsFormat.format(scaledToDecimal(units, 2))}x`;
  }
}
