/** Contas de posição do gráfico de evolução, separadas do desenho para serem testadas sem tela. */

export type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
export type LabelPoint = {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  /** Maior primeiro: quem tem prioridade escolhe o lugar. */ readonly priority: number;
};
export type PlacedLabel = {
  readonly box: Box;
  /** Centro do texto e linha de base. */ readonly x: number;
  readonly y: number;
};
type Vertex = readonly [x: number, y: number];

const WIDTH = 1000,
  MARGIN = 12,
  GUTTER = 110,
  MIN_COLUMN = 33;
export const LABEL_HEIGHT = 17;
/** Folga entre o ponto e o texto, e entre um texto e o vizinho. */
const POINT_GAP = 8,
  LABEL_GAP = 2,
  LABEL_PADDING = 4,
  POINT_RADIUS = 5;

/** Largura aproximada do texto, um pouco para mais: serve para reservar espaço sem medir a tela. */
export function textWidth(text: string, size = 13): number {
  let units = 0;
  for (const char of text)
    units += /[.,:;'il\s]/.test(char) ? 0.32 : /[%MWmw≈—]/.test(char) ? 0.92 : /[A-Z]/.test(char) ? 0.7 : 0.62;
  return units * size;
}

export type PlotLayout = {
  readonly width: number;
  readonly left: number;
  readonly right: number;
  readonly column: number;
  readonly months: number;
};

/** Área dos meses. `gutter` reserva à direita a margem dos rótulos de teto e média, que assim não caem sobre barras nem pontos. */
export function plotLayout(months: number, gutter: boolean): PlotLayout {
  const margin = gutter ? GUTTER : MARGIN;
  const width = Math.max(WIDTH, MARGIN + months * MIN_COLUMN + margin);
  const right = width - margin;
  return { width, left: MARGIN, right, column: (right - MARGIN) / Math.max(1, months), months };
}

export const columnCenter = (layout: PlotLayout, index: number): number => layout.left + layout.column * (index + 0.5);

/** Mês mais próximo da posição do mouse, em unidades do desenho. */
export function nearestColumn(layout: PlotLayout, x: number): number {
  return Math.min(layout.months - 1, Math.max(0, Math.floor((x - layout.left) / layout.column)));
}

/** Escala da linha. Fora do zero, uma oscilação pequena continua parecendo pequena: a faixa tem no mínimo 12% do valor. */
export function lineDomain(
  values: readonly number[],
  reference: number | null,
  fromZero: boolean,
): { min: number; max: number } {
  const all = reference === null ? values : [...values, reference];
  if (all.length === 0) return { min: 0, max: 1 };
  const high = Math.max(...all),
    low = Math.min(...all);
  if (fromZero) return { min: 0, max: high * 1.08 || 1 };
  const reach = Math.max(high - low, high * 0.12) * 0.6,
    middle = (high + low) / 2;
  return reach > 0 ? { min: Math.max(0, middle - reach), max: middle + reach } : { min: 0, max: 1 };
}

const overlaps = (a: Box, b: Box, gap: number) =>
  a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

function crossesCurve(box: Box, [x1, y1]: Vertex, [x2, y2]: Vertex): boolean {
  const from = Math.max(box.left, x1),
    to = Math.min(box.right, x2);
  if (from >= to) return false;
  const at = (x: number) => y1 + ((y2 - y1) * (x - x1)) / (x2 - x1);
  return Math.min(at(from), at(to)) < box.bottom && Math.max(at(from), at(to)) > box.top;
}

/**
 * Lugar de cada rótulo da linha. Nunca cruza a linha de referência (o teto), nunca encosta em outro
 * rótulo e nunca sai da área; entre os lugares que sobram, prefere acima do ponto e longe da curva.
 * Quem não couber fica `null` e aparece ao passar o mouse, porque o mês em foco é colocado primeiro.
 */
export function placeLabels(
  points: readonly LabelPoint[],
  { reference, bounds, curve = [] }: { reference: number | null; bounds: Box; curve?: readonly (readonly Vertex[])[] },
): (PlacedLabel | null)[] {
  const result: (PlacedLabel | null)[] = points.map(() => null);
  const taken: Box[] = [];
  const marks: readonly Vertex[] = [...points.map(({ x, y }) => [x, y] as const), ...curve.flat()];
  const order = points
    .map((point, index) => ({ point, index }))
    .sort((a, b) => b.point.priority - a.point.priority || b.index - a.index);
  const focus = order[0]?.index;
  for (const { point, index } of order) {
    const half = textWidth(point.text) / 2 + LABEL_PADDING;
    const x = Math.min(bounds.right - half, Math.max(bounds.left + half, point.x));
    const tops = [point.y - POINT_GAP - LABEL_HEIGHT, point.y + POINT_GAP];
    if (reference !== null) tops.push(reference - LABEL_GAP - LABEL_HEIGHT, reference + LABEL_GAP);
    let best: { box: Box; cost: number } | null = null;
    tops.forEach((top, position) => {
      const box: Box = { left: x - half, right: x + half, top, bottom: top + LABEL_HEIGHT };
      if (box.top < bounds.top || box.bottom > bounds.bottom) return;
      if (reference !== null && box.top < reference + 1 && reference - 1 < box.bottom) return;
      if (taken.some(other => overlaps(box, other, LABEL_GAP))) return;
      const covered = marks.filter(([mx, my]) =>
        overlaps(box, { left: mx, right: mx, top: my, bottom: my }, POINT_RADIUS),
      ).length;
      if (covered > 0 && index !== focus) return;
      const crossings = curve.reduce(
        (sum, run) => sum + run.slice(1).filter((end, i) => crossesCurve(box, run[i]!, end)).length,
        0,
      );
      const distance = Math.abs((box.top + box.bottom) / 2 - point.y);
      const cost = covered * 100 + crossings * 10 + (position === 1 ? 1 : 0) + (position > 1 ? distance / 4 : 0);
      if (best === null || cost < best.cost) best = { box, cost };
    });
    const chosen = best as { box: Box; cost: number } | null;
    if (!chosen) continue;
    taken.push(chosen.box);
    result[index] = { box: chosen.box, x, y: chosen.box.bottom - 4.5 };
  }
  return result;
}
