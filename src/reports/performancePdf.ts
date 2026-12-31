import { EMPTY_VALUE, formatMetric, formatVariation } from "../domain/format";
import { adsReason, variationTone, type MetricValue } from "../domain/metrics";
import {
  oneSidedNote,
  REPORT_INDICATORS,
  reportEstimate,
  reportMonthLabel,
  type PerformanceReport,
  type ReportMetricId,
} from "../domain/performanceReport";
import {
  barScale,
  BOTTOM,
  COLORS,
  createPdfPage,
  labelOf,
  MARGIN,
  shown,
  tone,
  valueColor,
  variation,
  WIDTH,
  type Cell,
} from "./pdfKit";

const share = (value: MetricValue | null, total: MetricValue | null) =>
  value?.defined && total?.defined && total.value.num > 0n
    ? formatVariation(
        (value.value.num * total.value.den * 1000n + (value.value.den * total.value.num) / 2n) /
          (value.value.den * total.value.num),
      ).replace(/^\+/, "")
    : EMPTY_VALUE;

/** PDF do mês: vetorial, local e imprimível. Importado sob demanda, depois de validar o recorte salvo. */
export function createPerformancePdf(report: PerformanceReport, comment = "", now = new Date()): Blob {
  const page = createPdfPage({
    title: "Relatório de desempenho",
    clientName: report.clientName,
    period: report.periodLabel,
    scopeName: report.scopeName,
    now,
    properties: {
      title: `Relatório de desempenho - ${report.clientName} - ${report.periodLabel}`,
      subject: `${report.scopeName}; vendas, ticket médio por par e anúncios`,
    },
  });
  const { doc, text, lines, fitted, line, ensure, newPage, heading, paragraph } = page;

  function kpis() {
    const col = (WIDTH - 12) / 3;
    for (let row = 0; row < 3; row++) {
      const items = REPORT_INDICATORS.slice(row * 3, row * 3 + 3);
      const prepared = items.map(item => ({ ...item, ...fitted(shown(report.values, item.id), col) }));
      const rowHeight = Math.max(...prepared.map(item => item.rows.length)) * 5.8 + 21;
      ensure(rowHeight);
      prepared.forEach((item, index) => {
        const x = MARGIN + index * (col + 6);
        text(item.label, x, page.y, 8.5, false, "muted");
        item.rows.forEach((value, i) => text(value, x, page.y + 8 + i * 5.8, item.size, true, valueColor(item.id)));
        const delta = variation(report.changes, item.id, reportEstimate(report, item.id));
        text(
          delta === "Sem base" ? delta : `${delta} vs mês anterior`,
          x,
          page.y + 9 + item.rows.length * 5.8,
          7.5,
          true,
          tone(item.id, report.changes),
        );
      });
      page.y += rowHeight;
    }
  }

  function table(headers: string[], widths: number[], rows: Cell[][], size = 8) {
    const render = (cells: Cell[], head = false) => {
      const lists = cells.map((cell, index) =>
        lines(typeof cell === "string" ? cell : cell.text, widths[index]! - 4, head ? 7.2 : size, head || index === 0),
      );
      const height = Math.max(...lists.map(list => list.length)) * 3.7 + 5;
      if (page.y + height > BOTTOM) {
        newPage();
        render(headers, true);
      }
      if (head) {
        doc.setFillColor(...COLORS.pale);
        doc.rect(MARGIN, page.y - 4, WIDTH, height, "F");
      }
      let x = MARGIN;
      lists.forEach((list, index) => {
        const cell = cells[index]!;
        const color = head ? "muted" : typeof cell === "string" ? "ink" : cell.color;
        list.forEach((row, i) =>
          text(
            row,
            index === 0 ? x + 2 : x + widths[index]! - 2,
            page.y + i * 3.7,
            head ? 7.2 : size,
            head || index === 0,
            color,
            index === 0 ? "left" : "right",
          ),
        );
        x += widths[index]!;
      });
      page.y += height;
      line(page.y - 4);
    };
    ensure(23);
    render(headers, true);
    rows.forEach(row => render(row));
    page.y += 5;
  }

  function chart() {
    ensure(85);
    heading("Evolução do faturamento - 6 meses");
    const available = report.months.flatMap(month =>
      month.values.revenue?.defined ? [month.values.revenue.value] : [],
    );
    const { max, fraction } = barScale(available);
    const left = MARGIN + 10,
      chartWidth = WIDTH - 10,
      column = chartWidth / report.months.length;
    const top = page.y + 6,
      baseline = top + 40;
    line(baseline, left);
    line(baseline - 20, left);
    line(baseline - 40, left);
    text("0", left - 3, baseline + 1, 7, false, "muted", "right");
    text("Máximo: " + formatMetric("revenue", { defined: true, value: max }), left, top - 4, 7, false, "muted");
    let changeRows = 1;
    report.months.forEach((month, index) => {
      const center = left + (index + 0.5) * column,
        value = month.values.revenue;
      const height = value?.defined ? fraction(value.value) * 40 : 0;
      if (height > 0) {
        const [r, g, b] = COLORS[month.partial ? "lightTeal" : "teal"];
        if (height < 0.35) {
          doc.setDrawColor(r, g, b);
          doc.setLineWidth(0.35);
          doc.line(center - column * 0.26, baseline - 0.2, center + column * 0.26, baseline - 0.2);
        } else {
          doc.setFillColor(r, g, b);
          doc.rect(center - column * 0.26, baseline - height, column * 0.52, height, "F");
        }
      }
      if (!height) text(month.present && value?.defined ? "0" : "-", center, baseline - 2, 8, false, "muted", "center");
      text(reportMonthLabel(month), center, baseline + 5, 7.5, false, "muted", "center");
      const delta = month.changes.revenue.available ? variation(month.changes, "revenue", month.estimate) : "-";
      const rows = lines(delta, column - 1, 7, true);
      changeRows = Math.max(changeRows, rows.length);
      rows.forEach((row, i) =>
        text(row, center, baseline + 11 + i * 3.5, 7, true, tone("revenue", month.changes), "center"),
      );
    });
    page.y = baseline + 15 + (changeRows - 1) * 3.5;
    paragraph(
      "Variação do faturamento contra o mês anterior. * indica mês parcial. Traço indica mês sem lançamento.",
      8,
    );
  }

  function marketTable() {
    heading("Desempenho por marketplace");
    const names = (["pairs", "revenue", "ads", "ticketPerPair", "roas"] as const).map(labelOf);
    table(
      ["Marketplace", ...names, "Variação do faturamento"],
      [35, 20, 34, 29, 24, 16, 24],
      report.markets.map(market => [
        market.coverage === "Mês completo" ? market.name : `${market.name}\n${market.coverage}`,
        shown(market.values, "pairs"),
        shown(market.values, "revenue"),
        shown(market.values, "ads"),
        shown(market.values, "ticketPerPair"),
        shown(market.values, "roas"),
        { text: variation(market.changes, "revenue", market.estimate), color: tone("revenue", market.changes) },
      ]),
    );
  }
  function participation() {
    // Título e barras na mesma página, para comparar de uma vez.
    ensure(Math.min(200, 19 + report.markets.length * 13));
    heading("Participação no faturamento");
    const total = report.values.revenue;
    if (!total?.defined || total.value.num === 0n) {
      paragraph("Sem faturamento positivo para calcular a participação.");
      return;
    }
    for (const market of report.markets) {
      if (!market.values.revenue) continue;
      const names = lines(market.name, 43, 8.5, true);
      ensure(names.length * 4 + 9);
      names.forEach((name, i) => text(name, MARGIN, page.y + i * 4, 8.5, true));
      const value = market.values.revenue;
      const scale = value.defined
        ? Number((value.value.num * total.value.den * 1_000_000n) / (value.value.den * total.value.num)) / 1_000_000
        : 0;
      doc.setFillColor(...COLORS.pale);
      doc.rect(61, page.y - 2.2, 110, 2, "F");
      if (scale > 0) {
        doc.setFillColor(...COLORS.teal);
        doc.rect(61, page.y - 2.2, 110 * scale, 2, "F");
      }
      text(share(value, total), MARGIN + WIDTH, page.y, 8.5, true, "ink", "right");
      page.y += Math.max(9, names.length * 4 + 3);
    }
    page.y += 4;
  }
  function reading() {
    heading("Leitura do período");
    const { revenue, ads } = report.changes;
    if (!revenue.available) {
      paragraph("Não há base comparável suficiente para apresentar a variação de faturamento deste recorte.");
      return;
    }
    const change = (id: ReportMetricId) =>
      `${labelOf(id)} ${variation(report.changes, id, reportEstimate(report, id))}`;
    const reason = ads.available
      ? `: ${adsReason(ads.tenthsOfPercent, revenue.tenthsOfPercent, variationTone("ads", ads.tenthsOfPercent, report.changes))}`
      : "";
    paragraph(`${change("revenue")} ${report.comparison}. ${change("ticketPerPair")}. ${change("ads")}${reason}.`);
  }
  function remarks() {
    if (!comment) return;
    heading("Comentário");
    // A fonte do PDF não tem emoji: sairia "?" no lugar.
    paragraph(comment.replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, "").trim(), 10, "ink");
  }
  function criteria() {
    paragraph(
      "Retorno s/ Ads (ROAS Global) = faturamento total ÷ gasto em Ads. Inclui vendas orgânicas e patrocinadas. Não representa lucro líquido. Ads por par = gasto em Ads ÷ pares. ~ indica comparação estimada pelo ritmo diário. Valores digitados a partir dos fechamentos salvos.",
      7.5,
    );
  }

  kpis();
  paragraph(report.comparison + ". " + report.coverage, 8);
  const note = oneSidedNote(report.months.at(-1)!);
  if (note) paragraph(note, 8.5, "ink");
  remarks();
  if (report.general) {
    marketTable();
    participation();
  }
  reading();
  chart();
  criteria();
  return page.finish();
}
