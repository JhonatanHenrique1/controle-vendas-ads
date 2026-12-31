import { jsPDF } from "jspdf";
import { EMPTY_VALUE, formatMetric, formatVariation } from "../domain/format";
import { variationTone, type MetricId } from "../domain/metrics";
import {
  REPORT_INDICATORS,
  type ReportChanges,
  type ReportMetricId,
  type ReportValues,
} from "../domain/performanceReport";
import { ratio, type Ratio } from "../domain/ratio";

/** Página A4, cores e blocos comuns aos relatórios mensal e anual. */
export const COLORS = {
  ink: [28, 34, 48],
  muted: [83, 97, 116],
  green: [25, 113, 72],
  red: [176, 42, 51],
  purple: [112, 86, 168],
  lilac: [154, 134, 200],
  teal: [49, 132, 120],
  lightTeal: [165, 216, 207],
  line: [219, 225, 231],
  pale: [244, 247, 249],
} as const;
export type Color = keyof typeof COLORS;
export type Cell = string | { text: string; color: Color };
export const MARGIN = 14,
  WIDTH = 182,
  BOTTOM = 276;

export const clean = (value: string) =>
  value
    .replaceAll("\u00a0", " ")
    .replace(/[—–]/g, "-")
    .replace(/≈/g, "~")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e\xa1-\xff\n]/gu, "?");
export const unitOf = (id: ReportMetricId): MetricId => REPORT_INDICATORS.find(item => item.id === id)!.unit;
export const labelOf = (id: ReportMetricId): string => REPORT_INDICATORS.find(item => item.id === id)!.label;
export const shown = (values: ReportValues, id: ReportMetricId) =>
  values[id] ? formatMetric(unitOf(id), values[id]) : EMPTY_VALUE;
export const valueColor = (id: ReportMetricId): Color => (id === "pairs" || id === "avgPerDay" ? "teal" : "purple");

export function tone(id: ReportMetricId, changes: ReportChanges): Color {
  const change = changes[id];
  if (!change.available) return "muted";
  const metric = id === "ticketPerPair" || id === "revenuePerDay" ? "revenue" : id === "adsPerDay" ? "ads" : id;
  const direction = variationTone(metric, change.tenthsOfPercent, changes);
  return direction === "favorable" ? "green" : direction === "unfavorable" ? "red" : "muted";
}

export function variation(changes: ReportChanges, id: ReportMetricId, estimate = false, missing = "Sem base"): string {
  const change = changes[id];
  return change.available ? `${estimate ? "~ " : ""}${formatVariation(change.tenthsOfPercent)}` : missing;
}

/** Maior valor do gráfico e a altura de cada barra em relação a ele, de 0 a 1. */
export function barScale(values: readonly Ratio[]) {
  const max = values.reduce<Ratio>((a, b) => (b.num * a.den > a.num * b.den ? b : a), ratio(0));
  // Só geometria usa Number. Não quantiza a razão: um valor pequeno e positivo não vira zero.
  const fraction = (value: Ratio) => (max.num > 0n ? Number(value.num * max.den) / Number(value.den * max.num) : 0);
  return { max, fraction };
}

export function createPdfPage(head: {
  title: string;
  clientName: string;
  period: string;
  scopeName: string;
  now: Date;
  properties: { title: string; subject: string };
}) {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
  const page = { doc, y: 0, text, lines, fitted, line, ensure, newPage, heading, paragraph, finish };
  doc.setProperties({ ...head.properties, author: "Controle de Vendas & Ads", creator: "Controle de Vendas & Ads" });

  function text(
    value: string,
    x: number,
    top: number,
    size = 9,
    bold = false,
    color: Color = "ink",
    align: "left" | "right" | "center" = "left",
  ) {
    const [r, g, b] = COLORS[color];
    doc.setTextColor(r, g, b);
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.text(clean(value), x, top, { align });
  }
  function lines(value: string, available: number, size = 9, bold = false): string[] {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    return doc.splitTextToSize(clean(value), available) as string[];
  }
  /** Valor em negrito no maior tamanho que cabe na largura, de 16 até 10; abaixo disso quebra a linha. */
  function fitted(value: string, available: number): { size: number; rows: string[] } {
    let size = 16;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(size);
    while (doc.getTextWidth(clean(value)) > available && size > 10) doc.setFontSize(--size);
    return { size, rows: lines(value, available, size, true) };
  }
  function line(top: number, x = MARGIN, end = MARGIN + WIDTH) {
    doc.setDrawColor(...COLORS.line);
    doc.setLineWidth(0.2);
    doc.line(x, top, end, top);
  }
  function header() {
    text(head.title, MARGIN, 22, 21, true);
    text(head.now.toLocaleDateString("pt-BR"), MARGIN + WIDTH, 15, 8, false, "muted", "right");
    const names = lines(head.clientName, 116, 12, true);
    names.forEach((name, index) => text(name, MARGIN, 32 + index * 5.2, 12, true));
    // O nome ocupa até 116 mm. Um período mais longo que o resto da linha quebra, sem encostar nele.
    const period = lines(head.period, WIDTH - 120, 10, true);
    period.forEach((row, index) => text(row, MARGIN + WIDTH, 32 + index * 4.6, 10, true, "ink", "right"));
    page.y = 32 + Math.max((names.length - 1) * 5.2, (period.length - 1) * 4.6) + 7;
    for (const scope of lines(head.scopeName, WIDTH, 9)) {
      text(scope, MARGIN, page.y, 9, false, "muted");
      page.y += 4.5;
    }
    page.y += 1;
    line(page.y);
    page.y += 10;
  }
  function newPage() {
    doc.addPage();
    header();
  }
  function ensure(height: number) {
    if (page.y + height > BOTTOM) newPage();
  }
  function heading(value: string) {
    ensure(19);
    text(value, MARGIN, page.y, 12, true);
    page.y += 7;
  }
  function paragraph(value: string, size = 8.5, color: Color = "muted") {
    for (const row of lines(value, WIDTH, size)) {
      ensure(5);
      text(row, MARGIN, page.y, size, false, color);
      page.y += 4.3;
    }
    page.y += 3;
  }
  /** Rodapé com numeração em todas as páginas. */
  function finish(): Blob {
    const pages = doc.getNumberOfPages();
    for (let number = 1; number <= pages; number++) {
      doc.setPage(number);
      line(283);
      text("Controle de Vendas & Ads | Dados digitados manualmente", MARGIN, 289, 7, false, "muted");
      text(`${number} / ${pages}`, MARGIN + WIDTH, 289, 7, false, "muted", "right");
    }
    return doc.output("blob");
  }
  header();
  return page;
}
