import { describe, expect, it } from "vitest";
import {
  LABEL_HEIGHT,
  lineDomain,
  nearestColumn,
  placeLabels,
  plotLayout,
  textWidth,
  type Box,
  type LabelPoint,
} from "./trendGeometry";

const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const crosses = (box: Box, y: number) => box.top < y && y < box.bottom;
const BOUNDS: Box = { left: 12, right: 890, top: 6, bottom: 140 };
const point = (x: number, y: number, priority = 1, text = "R$ 2,00"): LabelPoint => ({ x, y, text, priority });

describe("rótulos da linha", () => {
  it("sem nada no caminho, ficam acima do ponto", () => {
    const [label] = placeLabels([point(200, 80)], { reference: null, bounds: BOUNDS });
    expect(label!.box.bottom).toBeLessThan(80);
  });

  it("valor colado no teto, por baixo da linha: o rótulo desce para não cruzar o tracejado", () => {
    // Ponto em 80 e teto em 72: acima do ponto o texto cairia em cima da linha do teto.
    const [label] = placeLabels([point(200, 80)], { reference: 72, bounds: BOUNDS });
    expect(label!.box.top).toBeGreaterThan(80);
    expect(crosses(label!.box, 72)).toBe(false);
  });

  it("valor igual ao teto: o rótulo não toca a linha", () => {
    const [label] = placeLabels([point(200, 80)], { reference: 80, bounds: BOUNDS });
    expect(crosses(label!.box, 80)).toBe(false);
  });

  it("prefere o lado por onde a curva não passa", () => {
    // Fundo de vale: a curva sobe dos dois lados, então o texto vai para baixo.
    const curve = [
      [150, 20],
      [200, 90],
      [250, 20],
    ] as const;
    const [label] = placeLabels([point(200, 90)], { reference: null, bounds: BOUNDS, curve: [curve] });
    expect(label!.box.top).toBeGreaterThan(90);
  });

  it("nas pontas, o texto fica dentro da área do gráfico", () => {
    const [first, last] = placeLabels([point(14, 80), point(888, 80)], { reference: null, bounds: BOUNDS });
    expect(first!.box.left).toBeGreaterThanOrEqual(BOUNDS.left);
    expect(last!.box.right).toBeLessThanOrEqual(BOUNDS.right);
  });

  it("nenhum rótulo cruza o teto, encosta em outro ou sai da área, com 3 a 26 meses e o teto em qualquer altura", () => {
    const problems: string[] = [];
    for (const months of [3, 6, 12, 18, 24, 26])
      for (let seed = 0; seed < 12; seed++)
        for (let reference = 34; reference <= 112; reference += 3) {
          const column = 878 / months;
          const points = Array.from({ length: months }, (_, i) =>
            // Metade dos pontos nasce em cima do teto ou a poucos pixels dele.
            point(
              12 + column * (i + 0.5),
              i % 2
                ? Math.min(112, Math.max(34, reference + ((i * 7 + seed) % 9) - 4))
                : 34 + ((i * 31 + seed * 17) % 79),
              i === seed % months ? 3 : 1,
            ),
          );
          const curve = [points.map(({ x, y }) => [x, y] as const)];
          const placed = placeLabels(points, { reference, bounds: BOUNDS, curve });
          const boxes = placed.flatMap(label => (label ? [label.box] : []));
          const where = `${months} meses, teto em ${reference}, série ${seed}`;
          if (placed[seed % months] === null) problems.push(`mês em foco sem rótulo: ${where}`);
          boxes.forEach((box, i) => {
            if (crosses(box, reference)) problems.push(`cruza o teto: ${where}`);
            if (
              box.left < BOUNDS.left ||
              box.right > BOUNDS.right ||
              box.top < BOUNDS.top ||
              box.bottom > BOUNDS.bottom
            )
              problems.push(`fora da área: ${where}`);
            if (boxes.slice(i + 1).some(other => overlaps(box, other))) problems.push(`rótulos encostados: ${where}`);
          });
        }
    expect(problems).toEqual([]);
  });
});

describe("medidas do gráfico", () => {
  it("cabe na mesma largura até 26 meses e, depois disso, rola em vez de espremer", () => {
    for (const months of [3, 6, 12, 24, 26]) expect(plotLayout(months, true).width).toBe(1000);
    const wide = plotLayout(40, true);
    expect(wide.width).toBeGreaterThan(1000);
    expect(wide.column).toBeGreaterThanOrEqual(33);
  });

  it("três letras do mês e o ano cabem na coluna mais estreita", () => {
    const { column } = plotLayout(60, true);
    expect(textWidth("Mai", 13)).toBeLessThan(column);
    expect(textWidth("2025", 12)).toBeLessThan(column);
  });

  it("os rótulos de teto e média ficam numa margem própria, fora da área dos meses", () => {
    const layout = plotLayout(12, true);
    expect(layout.width - layout.right).toBeGreaterThan(textWidth("Teto R$ 12,50", 13));
    expect(plotLayout(12, false).right).toBeGreaterThan(layout.right);
  });

  it("o mouse escolhe a coluna mais próxima, inclusive nas margens", () => {
    const layout = plotLayout(12, true);
    expect(nearestColumn(layout, layout.left + layout.column * 3.2)).toBe(3);
    expect(nearestColumn(layout, -50)).toBe(0);
    expect(nearestColumn(layout, 5000)).toBe(11);
  });

  it("Ads começa no zero; ticket aproxima a escala sem exagerar oscilação pequena", () => {
    expect(lineDomain([2, 4], 3, true).min).toBe(0);
    expect(lineDomain([2, 4], 9, true).max).toBeGreaterThan(9);
    const ticket = lineDomain([6_190, 6_400], null, false);
    expect(ticket.min).toBeGreaterThan(5_000);
    expect(ticket.max - ticket.min).toBeGreaterThan(600);
    expect(lineDomain([], null, true)).toEqual({ min: 0, max: 1 });
  });

  it("a altura do rótulo cabe na folga reservada acima e abaixo da faixa da linha", () => {
    expect(LABEL_HEIGHT).toBeLessThanOrEqual(18);
  });
});
