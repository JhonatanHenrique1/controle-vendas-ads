/**
 * Decide colunas e tamanho dos valores do painel a partir do espaço real do painel.
 * Prefere reorganizar colunas a encolher a fonte abaixo de 24px, e coloca a variação
 * ao lado do número só quando cabe em todos os indicadores (composição uniforme).
 */
export type MetricLayout = {
  readonly columns: 1 | 2 | 3;
  readonly fontSize: number;
  readonly variationInline: boolean;
};

/** Largura do valor por 1px de fonte, e largura fixa da variação (0 quando não há). */
export type MetricMeasure = { readonly valueEm: number; readonly variationWidth: number };

export const MAX_VALUE_FONT = 32;
export const MIN_VALUE_FONT = 24;
const LAST_RESORT_FONT = 18;

export const DEFAULT_METRIC_LAYOUT: MetricLayout = {
  columns: 3,
  fontSize: MAX_VALUE_FONT,
  variationInline: false,
};

export function chooseMetricLayout(input: {
  width: number;
  columnGap: number;
  inlineGap: number;
  metrics: readonly MetricMeasure[];
}): MetricLayout {
  const { width, columnGap, inlineGap, metrics } = input;
  const widest = Math.max(0.01, ...metrics.map(metric => metric.valueEm));
  const fitsInline = (cell: number, font: number) =>
    metrics.every(
      metric => metric.variationWidth === 0 || metric.valueEm * font + inlineGap + metric.variationWidth <= cell,
    );

  for (const columns of [3, 2] as const) {
    const cell = (width - columnGap * (columns - 1)) / columns;
    const fontSize = Math.min(MAX_VALUE_FONT, Math.floor(cell / widest));
    if (fontSize >= MIN_VALUE_FONT) {
      return { columns, fontSize, variationInline: fitsInline(cell, fontSize) };
    }
  }
  const fontSize = Math.max(LAST_RESORT_FONT, Math.min(MAX_VALUE_FONT, Math.floor(width / widest)));
  return { columns: 1, fontSize, variationInline: fitsInline(width, fontSize) };
}

export function sameLayout(a: MetricLayout, b: MetricLayout): boolean {
  return a.columns === b.columns && a.fontSize === b.fontSize && a.variationInline === b.variationInline;
}
