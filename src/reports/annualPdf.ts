import { annualIndicators, annualProblem, type AnnualOptions } from "../domain/annualReport";
import { EMPTY_VALUE, formatMetric } from "../domain/format";
import type { MetricValue } from "../domain/metrics";
import {
  FUTURE_STATUS,
  reportEstimate,
  type OneSidedMarket,
  type PerformanceReport,
  type ReportChanges,
  type ReportMetricId,
  type ReportMonth,
  type ReportValues,
} from "../domain/performanceReport";
import { monthLabel } from "../domain/period";
import { TICKET_HELP } from "../domain/ticket";
import {
  barScale,
  BOTTOM,
  clean,
  COLORS,
  createPdfPage,
  labelOf,
  MARGIN,
  shown,
  tone,
  unitOf,
  valueColor,
  variation,
  WIDTH,
  type Color,
} from "./pdfKit";

/** Uma linha das tabelas: valores e as variações na ordem das colunas (`null` = não se aplica). */
type Row = {
  label: string;
  values: ReportValues;
  against: ({ changes: ReportChanges; estimate: boolean } | null)[];
  total?: boolean;
};

const PER_DAY: readonly ReportMetricId[] = ["revenuePerDay", "avgPerDay", "adsPerDay"];
const shortMonth = (month: number) => monthLabel(month).slice(0, 3);
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
/** "jan", "jan e mar"; três ou mais seguidos viram "jan a mar". */
function monthList(months: readonly number[]): string {
  const groups: number[][] = [];
  for (const month of months) {
    const last = groups.at(-1);
    if (last && last.at(-1) === month - 1) last.push(month);
    else groups.push([month]);
  }
  const names = groups
    .flatMap(group =>
      group.length > 2 ? [`${shortMonth(group[0]!)} a ${shortMonth(group.at(-1)!)}`] : group.map(shortMonth),
    )
    .map(name => name.toLocaleLowerCase("pt-BR"));
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : (names[0] ?? "");
}

/** PDF do ano com as partes, os indicadores e as comparações escolhidos. O que foi desmarcado não aparece nem nos textos. */
export function createAnnualPdf(report: PerformanceReport, options: AnnualOptions, now = new Date()): Blob {
  if (report.mode.kind !== "year") throw Error("Escolha um ano para gerar o relatório anual.");
  const problem = annualProblem(options, report.general);
  if (problem) throw Error(problem);
  const year = report.mode.year;
  const indicators = annualIndicators(options);
  const { vsMonth, vsYear } = options;
  const byMarket = options.markets && report.general;
  /** Há mês a mês no arquivo; há total do ano no arquivo. */
  const monthly = options.chart || options.months,
    yearly = options.cards || options.months || byMarket;
  /** O gráfico sozinho mostra só o primeiro indicador: os textos não citam os outros. */
  const printed = yearly ? indicators : indicators.slice(0, 1);
  const has = (id: ReportMetricId) => printed.includes(id);
  const future = report.months.some(month => month.status === FUTURE_STATUS);
  const comparable =
    report.comparableCount === 1 ? "o mês completo lançado" : `os ${report.comparableCount} meses completos lançados`;
  const page = createPdfPage({
    title: "Relatório anual",
    clientName: report.clientName,
    period: report.periodLabel,
    scopeName: report.scopeName,
    now,
    properties: { title: `Relatório anual - ${report.clientName} - ${year}`, subject: report.scopeName },
  });
  const { doc, text, lines, fitted, line, ensure, newPage, heading, paragraph } = page;
  const fill = (color: Color) => {
    const [r, g, b] = COLORS[color];
    doc.setFillColor(r, g, b);
  };

  function cards() {
    const col = (WIDTH - 12) / 3;
    for (let row = 0; row < indicators.length; row += 3) {
      const prepared = indicators.slice(row, row + 3).map(id => ({ id, ...fitted(shown(report.values, id), col) }));
      const valueHeight = Math.max(...prepared.map(item => item.rows.length)) * 5.8;
      const rowHeight = valueHeight + (vsYear ? 21 : 14);
      ensure(rowHeight);
      prepared.forEach(({ id, size, rows }, index) => {
        const x = MARGIN + index * (col + 6);
        text(labelOf(id), x, page.y, 8.5, false, "muted");
        rows.forEach((value, i) => text(value, x, page.y + 8 + i * 5.8, size, true, valueColor(id)));
        if (!vsYear) return;
        const delta = variation(report.changes, id, false, "");
        text(
          delta ? `${delta} vs ${year - 1}` : `Sem base em ${year - 1}`,
          x,
          page.y + 9 + rows.length * 5.8,
          7.5,
          true,
          tone(id, report.changes),
        );
      });
      page.y += rowHeight;
    }
  }

  function coverage() {
    const present = report.months.filter(month => month.present);
    const partial = present.filter(month => month.partial).length;
    const sentences = [
      `${plural(present.length, "mês lançado", "meses lançados")} em ${year}${partial ? `, ${future ? plural(partial, "parcial ou futuro", "parciais ou futuros") : plural(partial, "parcial", "parciais")}` : ""}.`,
    ];
    if (vsYear && yearly)
      sentences.push(
        report.comparableCount
          ? `A variação do ano sobre ${year - 1} usa só ${comparable} nos dois anos.`
          : `Não há mês completo lançado nos dois anos para calcular a variação do ano sobre ${year - 1}.`,
      );
    if (yearly && PER_DAY.some(id => has(id) && !report.values[id]?.defined))
      sentences.push(
        "As médias por dia do ano ficam indisponíveis quando há mês sem dias encerrados ou marketplaces com datas de corte diferentes.",
      );
    paragraph(sentences.join(" "), 8);
    page.y += 4;
  }

  /** Barras do primeiro indicador marcado. Com a comparação anual ligada, o ano anterior fica ao lado. */
  function chart() {
    const id = indicators[0]!,
      unit = unitOf(id);
    const before = vsYear && report.months.some(month => month.yearAgo.values[id]?.defined);
    const rowsBelow = [
      ...(vsMonth
        ? [{ label: "vs mês ant.", of: (month: ReportMonth) => ({ changes: month.changes, estimate: month.estimate }) }]
        : []),
      ...(vsYear ? [{ label: `vs ${year - 1}`, of: (month: ReportMonth) => month.yearAgo }] : []),
    ];
    ensure(92);
    heading(`${labelOf(id)} mês a mês`);
    const all = report.months
      .flatMap(month => [month.values[id], before ? month.yearAgo.values[id] : null])
      .flatMap(value => (value?.defined ? [value.value] : []));
    const { max, fraction } = barScale(all);
    const left = MARGIN + 17,
      column = (WIDTH - 17) / 12,
      bar = before ? 4.6 : 7;
    let x = left;
    const key = (label: string, color: Color) => {
      fill(color);
      doc.rect(x, page.y - 2.3, 2.6, 2.6, "F");
      text(label, x + 4, page.y, 7.5, false, "muted");
      x += 4 + doc.getTextWidth(clean(label)) + 6;
    };
    const partial = report.months.some(month => month.partial && month.values[id]?.defined);
    if (before) key(String(year - 1), "lilac");
    if (before || partial) key(String(year), "teal");
    if (partial) key(`${year}, ${future ? "parcial ou futuro" : "parcial"}`, "lightTeal");
    text(
      `Máximo: ${formatMetric(unit, { defined: true, value: max })}`,
      MARGIN + WIDTH,
      page.y,
      7.5,
      false,
      "muted",
      "right",
    );
    const baseline = page.y + 46;
    for (const level of [0, 20, 40]) line(baseline - level, left);
    text("0", left - 2, baseline + 1, 7, false, "muted", "right");
    const draw = (value: MetricValue | null, center: number, color: Color, missing: string) => {
      const height = value?.defined ? fraction(value.value) * 40 : 0;
      if (!height) {
        if (missing) text(value?.defined ? "0" : missing, center, baseline - 2, 7.5, false, "muted", "center");
        return;
      }
      fill(color);
      const visible = Math.max(height, 0.35);
      doc.rect(center - bar / 2, baseline - visible, bar, visible, "F");
    };
    report.months.forEach((month, index) => {
      const center = left + (index + 0.5) * column,
        side = before ? bar / 2 + 0.3 : 0;
      if (before) draw(month.yearAgo.values[id], center - side, "lilac", "");
      draw(month.values[id], center + side, month.partial ? "lightTeal" : "teal", "-");
      text(
        `${shortMonth(month.period.month)}${month.partial ? "*" : ""}`,
        center,
        baseline + 5,
        7.5,
        false,
        "muted",
        "center",
      );
    });
    page.y = baseline + 11;
    for (const { label, of } of rowsBelow) {
      const cells = report.months.map(month => {
        const { changes, estimate } = of(month);
        return {
          rows: lines(variation(changes, id, reportEstimate({ estimate }, id), "-"), column - 0.6, 6.8, true),
          color: tone(id, changes),
        };
      });
      text(label, MARGIN, page.y, 7, false, "muted");
      cells.forEach(({ rows, color }, index) =>
        rows.forEach((row, i) =>
          text(row, left + (index + 0.5) * column, page.y + i * 3.3, 6.8, true, color, "center"),
        ),
      );
      page.y += 5 + (Math.max(...cells.map(cell => cell.rows.length)) - 1) * 3.3;
    }
    page.y += 1;
    const note = legend([id]);
    if (note) paragraph(note, 7.5);
    page.y += 3;
  }

  /** Explica só os sinais que aparecem de fato. Vazio quando não há nenhum. */
  function legend(ids: readonly ReportMetricId[], total = false): string {
    const sides = report.months.flatMap(month => [
      ...(vsMonth ? [{ month, changes: month.changes, estimate: month.estimate }] : []),
      ...(vsYear ? [{ month, changes: month.yearAgo.changes, estimate: month.yearAgo.estimate }] : []),
    ]);
    const estimated = sides.some(side => ids.some(id => side.changes[id].available && reportEstimate(side, id)));
    const missing = sides.some(side => side.month.present && ids.some(id => !side.changes[id].available));
    const notes = [
      ...(!total && report.months.some(month => month.partial)
        ? [future ? "* mês parcial ou futuro." : "* mês parcial."]
        : []),
      ...(estimated
        ? ["~ estimativa pelo ritmo diário: o mês parcial é comparado com a mesma quantidade de dias do outro mês."]
        : []),
      ...(missing ? ["- sem base para comparar."] : []),
      ...(total && vsYear && report.comparableCount
        ? [`Na linha do ano, a variação usa só ${comparable} nos dois anos.`]
        : []),
    ];
    return notes.join(" ");
  }

  /**
   * Cada indicador ocupa o valor e uma coluna por comparação. O que não cabe na largura vai para
   * a tabela seguinte. `note` explica os sinais logo abaixo da última tabela, na mesma página.
   */
  function tables(title: string, first: string, comparisons: readonly string[], rows: readonly Row[], note: string) {
    const titleHeight = 8,
      noteHeight = note ? lines(note, WIDTH, 7.5).length * 4.3 : 0;
    const perTable = [5, 3, 2][comparisons.length]!;
    const labelWidth = 28,
      block = (WIDTH - labelWidth) / perTable;
    const changeWidth = comparisons.length === 2 ? 22 : 21,
      valueWidth = block - changeWidth * comparisons.length;
    for (let start = 0; start < indicators.length; start += perTable) {
      const ids = indicators.slice(start, start + perTable);
      const tableWidth = labelWidth + block * ids.length;
      const prepared = rows.map(row => {
        const cells: { rows: string[]; color: Color; bold: boolean; right: number }[] = [];
        ids.forEach((id, index) => {
          const x = MARGIN + labelWidth + block * index;
          cells.push({
            rows: lines(shown(row.values, id), valueWidth - 2, 8, row.total),
            color: "ink",
            bold: !!row.total,
            right: x + valueWidth,
          });
          row.against.forEach((side, column) =>
            cells.push({
              rows: side
                ? lines(variation(side.changes, id, reportEstimate(side, id), EMPTY_VALUE), changeWidth - 2, 8, true)
                : [],
              color: side ? tone(id, side.changes) : "muted",
              bold: true,
              right: x + valueWidth + changeWidth * (column + 1),
            }),
          );
        });
        const label = row.label
          .split("\n")
          .flatMap((part, index) =>
            lines(part, labelWidth - 3, index ? 6.8 : 8, !index).map(value => ({ value, small: index > 0 })),
          );
        return {
          row,
          cells,
          label,
          height: Math.max(label.length, ...cells.map(cell => cell.rows.length)) * 3.5 + 3.1,
        };
      });
      const headHeight = 7;
      const head = () => {
        fill("pale");
        doc.rect(MARGIN, page.y - 4.4, tableWidth, headHeight, "F");
        text(first, MARGIN + 2, page.y, 7.4, true, "muted");
        ids.forEach((id, index) => {
          const x = MARGIN + labelWidth + block * index + valueWidth - 2;
          text(labelOf(id), x, page.y, 7.4, true, "ink", "right");
          comparisons.forEach((name, column) =>
            text(name, x + changeWidth * (column + 1), page.y, 7.2, false, "muted", "right"),
          );
        });
        page.y += headHeight;
      };
      // Mantém a tabela inteira na mesma página sempre que ela couber em uma.
      const height =
        headHeight + prepared.reduce((sum, item) => sum + item.height, 0) + (start === 0 ? titleHeight : 0);
      const last = start + perTable >= indicators.length;
      ensure(Math.min(height + (last && note ? noteHeight + 4 : 0), 200));
      if (start === 0) {
        text(title, MARGIN, page.y, 12, true);
        page.y += titleHeight;
      }
      head();
      for (const { row, cells, label, height: rowHeight } of prepared) {
        if (page.y + rowHeight > BOTTOM) {
          newPage();
          head();
        }
        if (row.total) {
          fill("pale");
          doc.rect(MARGIN, page.y - 4, tableWidth, rowHeight, "F");
        }
        label.forEach(({ value, small }, i) =>
          text(value, MARGIN + 2, page.y + i * 3.5, small ? 6.8 : 8, !small, small ? "muted" : "ink"),
        );
        for (const cell of cells)
          cell.rows.forEach((value, i) =>
            text(value, cell.right - 2, page.y + i * 3.5, 8, cell.bold, cell.color, "right"),
          );
        page.y += rowHeight;
        line(page.y - 4, MARGIN, MARGIN + tableWidth);
      }
      page.y += 5;
    }
    if (!note) return;
    page.y -= 2;
    ensure(noteHeight);
    paragraph(note, 7.5);
    page.y += 3;
  }

  const yearTotal = { changes: report.changes, estimate: false };
  function months() {
    tables(
      "Mês a mês",
      "Mês",
      [...(vsMonth ? ["vs mês ant."] : []), ...(vsYear ? [`vs ${year - 1}`] : [])],
      [
        ...report.months.map((month): Row => ({
          label:
            month.status === "Mês completo"
              ? monthLabel(month.period.month)
              : `${monthLabel(month.period.month)}\n${month.status}`,
          values: month.values,
          against: [...(vsMonth ? [month] : []), ...(vsYear ? [month.yearAgo] : [])],
        })),
        {
          label: report.periodLabel,
          values: report.values,
          against: [...(vsMonth ? [null] : []), ...(vsYear ? [yearTotal] : [])],
          total: true,
        },
      ],
      legend(indicators, true),
    );
  }

  function markets() {
    const rows = report.markets.filter(market => market.savedMonths > 0);
    tables(
      "Ano por marketplace",
      "Marketplace",
      vsYear ? [`vs ${year - 1}`] : [],
      [
        ...rows.map((market): Row => ({
          label: `${market.name}\n${vsYear ? `${market.comparableCount} de ${plural(market.savedMonths, "comparado", "comparados")}` : plural(market.savedMonths, "mês", "meses")}`,
          values: market.values,
          against: vsYear ? [{ changes: market.changes, estimate: false }] : [],
        })),
        { label: "Todos", values: report.values, against: vsYear ? [yearTotal] : [], total: true },
      ],
      vsYear ? "Comparados: meses completos lançados nos dois anos. Só eles entram na variação." : "",
    );
  }

  /** "Shopee (jan a mar)", para os meses em que só um dos lados tem o marketplace. */
  function oneSided(of: (month: ReportMonth) => OneSidedMarket[]): string {
    const found = new Map<string, number[]>();
    for (const month of report.months)
      for (const { name } of of(month)) found.set(name, [...(found.get(name) ?? []), month.period.month]);
    return [...found].map(([name, list]) => `${name} (${monthList(list)})`).join(", ");
  }

  function notes() {
    const compared = monthly && (vsMonth || vsYear);
    const varied = (options.months && compared) || (vsYear && yearly) ? indicators : compared ? printed : [];
    const coloredAds = (["ads", "adsPerDay"] as const)
      .filter(id => varied.includes(id))
      .map(labelOf)
      .join(" e ");
    const sides = [
      ...(compared && vsMonth ? [["o mês anterior", oneSided(month => month.oneSided)]] : []),
      ...(compared && vsYear ? [[String(year - 1), oneSided(month => month.yearAgo.oneSided)]] : []),
    ].filter(([, list]) => list);
    const paragraphs = [
      [
        compared &&
          report.general &&
          `Cada mês compara o total de todos os marketplaces com o total do ${[vsMonth && "mês anterior", vsYear && `mesmo mês de ${year - 1}`].filter(Boolean).join(" e do ")}.`,
        sides.length &&
          `Marketplace lançado em só um dos lados entra na variação do total. ${sides.map(([base, list]) => `Na comparação com ${base}: ${list}.`).join(" ")}`,
      ],
      [
        has("ticketPerPair") && TICKET_HELP,
        has("roas") &&
          "Retorno s/ Ads (ROAS Global) divide o faturamento total informado pelo gasto em Ads. Inclui vendas orgânicas e patrocinadas. Não representa lucro líquido.",
        has("adsPerPair") && "Ads por par = gasto em Ads / pares vendidos; não inclui custo do produto.",
        PER_DAY.some(has) &&
          "Médias por dia respeitam as datas de corte; datas incompatíveis deixam o indicador indisponível.",
      ],
      [
        coloredAds &&
          `A cor de ${coloredAds} considera ${has("roas") && has("adsPerPair") ? "Retorno s/ Ads e Ads por par em conjunto" : "a eficiência do investimento"}: divergência ou falta de base fica neutra.`,
        varied.length > 0 && "Alta ou queda não comprova lucro nem identifica a causa.",
      ],
      [
        `Dados informados manualmente, a partir dos fechamentos mensais salvos. Rascunhos, projeções e lançamentos do Controle semanal ficam fora. Emitido em ${now.toLocaleString("pt-BR")}.`,
      ],
    ]
      .map(sentences => sentences.filter(Boolean).join(" "))
      .filter(Boolean);
    // O bloco inteiro muda de página junto: nada de uma última folha com duas linhas.
    ensure(7 + paragraphs.reduce((sum, value) => sum + lines(value, WIDTH, 8).length * 4.3 + 3, 0));
    heading("Observações e critérios");
    for (const value of paragraphs) paragraph(value, 8);
  }

  if (options.cards) cards();
  coverage();
  if (options.chart) chart();
  if (options.months) months();
  if (byMarket) markets();
  if (options.notes) notes();
  return page.finish();
}
