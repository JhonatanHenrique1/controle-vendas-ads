import { jsPDF } from "jspdf";
import { EMPTY_VALUE, formatMetric, formatMoney, formatPairs, formatVariation } from "../domain/format";
import { marketplaceName, type Workspace } from "../domain/marketplace";
import { variationTone, type MetricId } from "../domain/metrics";
import { dailyMoney, formatWeekDay, shiftDay, weekLabel, weekdayLabel, type WeeklySummary } from "../domain/weekly";
import { weeklyInsights } from "../domain/weeklyInsights";
import { indicators } from "../ui/indicators";
import { count } from "../ui/texts";
import { clean } from "./pdfKit";

const [PAIRS, REVENUE, ADS, ROAS, ADS_PER_PAIR] = indicators("pairs", "revenue", "ads", "roas", "adsPerPair").map(
  item => item.label,
) as [string, string, string, string, string];
const COLORS = {
  ink: [28, 34, 48],
  muted: [83, 95, 112],
  green: [25, 113, 72],
  red: [176, 42, 51],
  lavender: [112, 86, 168],
  line: [219, 225, 231],
  pale: [244, 247, 249],
} as const;

/** PDF vetorial e local. Este módulo só é carregado ao pedir o relatório. */
export function createWeeklyPdf(
  base: Workspace,
  clientId: string,
  scopeName: string,
  summary: WeeklySummary,
  now = new Date(),
): Blob {
  if (!summary.total.count) throw Error("Salve pelo menos um dia para gerar o relatório.");
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
  const client = base.clients.find(c => c.id === clientId);
  if (!client) throw Error("Cliente não encontrado.");
  doc.setProperties({
    title: `Relatório semanal - ${client.name} - ${weekLabel(summary.start)}`,
    subject: "Vendas, faturamento e anúncios por dia e marketplace",
    author: "Controle de Vendas & Ads",
    creator: "Controle de Vendas & Ads",
  });
  const margin = 14,
    width = 182,
    bottom = 278;
  let y = 0;
  const color = (key: keyof typeof COLORS) => {
    const [r, g, b] = COLORS[key];
    doc.setTextColor(r, g, b);
  };
  const text = (
    value: string,
    x: number,
    top: number,
    size = 9,
    bold = false,
    align: "left" | "right" | "center" = "left",
  ) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.text(clean(value), x, top, { align });
  };
  function header() {
    color("green");
    text("RELATÓRIO SEMANAL", margin, 17, 10, true);
    color("ink");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    const nameLines = doc.splitTextToSize(clean(client!.name), width);
    doc.text(nameLines, margin, 26);
    y = 26 + (nameLines.length - 1) * 7;
    color("muted");
    text(weekLabel(summary.start), margin, y + 7, 10);
    y += 13;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const scopeLines = doc.splitTextToSize(clean(scopeName), width);
    doc.text(scopeLines, margin, y);
    y += scopeLines.length * 4 + 3;
    doc.setDrawColor(...COLORS.line);
    doc.line(margin, y, margin + width, y);
    y += 9;
  }
  const ensure = (height: number) => {
    if (y + height > bottom) {
      doc.addPage();
      header();
    }
  };
  const paragraph = (value: string, size = 9) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(clean(value), width);
    for (const line of lines as string[]) {
      ensure(5);
      color("muted");
      text(line, margin, y, size);
      y += 4.5;
    }
    y += 3;
  };
  const heading = (title: string) => {
    ensure(16);
    color("ink");
    text(title, margin, y, 12, true);
    y += 7;
  };
  const metricText = (id: MetricId) =>
    summary.total.metrics ? formatMetric(id, summary.total.metrics[id]) : EMPTY_VALUE;
  header();
  const tiles: { id: MetricId; label: string }[] = [
    { id: "pairs", label: "Pares vendidos" },
    { id: "revenue", label: "Faturamento" },
    { id: "ads", label: "Gasto em Ads" },
    { id: "avgPerDay", label: "Pares por dia informado" },
    { id: "roas", label: "Retorno s/ Ads" },
    { id: "adsPerPair", label: "Ads por par" },
  ];
  ensure(69);
  const tileTop = y,
    tileWidth = (width - 12) / 3;
  tiles.forEach(({ id, label }, index) => {
    const x = margin + (index % 3) * (tileWidth + 6),
      top = tileTop + Math.floor(index / 3) * 32;
    doc.setFillColor(...COLORS.pale);
    doc.roundedRect(x, top - 4, tileWidth, 28, 2, 2, "F");
    color("muted");
    text(label, x + 3, top + 1, 8);
    const value = clean(metricText(id));
    let size = 15;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(size);
    while (doc.getTextWidth(value) > tileWidth - 6 && size > 7) {
      doc.setFontSize(--size);
    }
    color(id === "pairs" || id === "avgPerDay" ? "green" : "lavender");
    text(value, x + 3, top + 9, size, true);
    const change = summary.comparison.changes[id];
    const tone = change.available ? variationTone(id, change.tenthsOfPercent, summary.comparison.changes) : "neutral";
    const note =
      id === "ads" && tone !== "neutral" ? (tone === "favorable" ? " · eficiência melhor" : " · eficiência pior") : "";
    color(tone === "favorable" ? "green" : tone === "unfavorable" ? "red" : "muted");
    text(
      change.available ? `${formatVariation(change.tenthsOfPercent)}${note}` : "Sem base de comparação",
      x + 3,
      top + 17,
      7,
    );
  });
  y += 66;
  const revenueDaily = dailyMoney(summary.total, "revenue"),
    adsDaily = dailyMoney(summary.total, "ads");
  paragraph(
    `Médias por dia informado: faturamento ${revenueDaily ? formatMetric("revenue", revenueDaily) : EMPTY_VALUE}; Ads ${adsDaily ? formatMetric("ads", adsDaily) : EMPTY_VALUE}. ${summary.total.days} de 7 dias com dados; ${summary.rows.length} de ${summary.expectedCells} registros possíveis de marketplace/dia.`,
  );
  paragraph(
    `Comparação com ${weekLabel(shiftDay(summary.start, -7))}: os percentuais consideram somente ${count(summary.comparison.cells, "registro de marketplace/dia presente", "registros de marketplace/dia presentes")} nas duas semanas (${count(summary.comparison.days, "dia distinto", "dias distintos")}).`,
    8,
  );
  heading("Leitura da semana");
  for (const insight of weeklyInsights(summary)) paragraph(insight);
  heading("Totais diários do filtro");
  table(
    ["Data", PAIRS, REVENUE, ADS, "Marketplaces"],
    [31, 25, 46, 46, 34],
    summary.daily.map(day => [
      formatWeekDay(day.date),
      day.total.count ? formatPairs(day.total.pairs) : "Não informado",
      day.total.count ? formatMoney(day.total.revenue) : "-",
      day.total.count ? formatMoney(day.total.ads) : "-",
      `${day.total.count}/${summary.marketCount}`,
    ]),
  );

  doc.addPage();
  header();
  heading("Evolução diária");
  paragraph(
    "As barras mostram os valores efetivamente informados na semana selecionada. Ausência de lançamento não representa venda zero. Não há projeção neste relatório.",
    8,
  );
  chart("Faturamento por dia", "revenue");
  chart("Gasto em Ads por dia", "ads");
  chart("Pares vendidos por dia", "pairs");
  doc.addPage();
  header();
  heading("Faturamento por marketplace");
  const marketMax = summary.byMarket.reduce((max, m) => (m.total.revenue > max ? m.total.revenue : max), 1n);
  for (const market of summary.byMarket) {
    if (!market.total.count) continue;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    const names = doc.splitTextToSize(clean(market.name), 115) as string[];
    ensure(names.length * 4.5 + 12);
    color("ink");
    doc.text(names, margin, y);
    color("muted");
    text(formatMoney(market.total.revenue), margin + width, y, 9, true, "right");
    y += names.length * 4.5;
    doc.setFillColor(...COLORS.line);
    doc.rect(margin, y, width, 2, "F");
    doc.setFillColor(...COLORS.lavender);
    doc.rect(margin, y, (width * Number(market.total.revenue)) / Number(marketMax), 2, "F");
    y += 9;
  }

  heading("Desempenho por marketplace");
  paragraph(
    "A variação de faturamento usa apenas dias da semana presentes nas duas semanas do mesmo marketplace. Totais e participação usam todos os dados informados no filtro. Coberturas diferentes exigem cuidado na comparação.",
    8,
  );
  table(
    ["Marketplace / cobertura", PAIRS, REVENUE, ADS, ROAS, ADS_PER_PAIR, "Variação do faturamento"],
    [38, 20, 31, 29, 19, 23, 22],
    summary.byMarket.map(m => {
      const c = m.comparison.changes.revenue;
      return [
        `${m.name}\n${m.total.days}/7 dias; ${count(m.comparison.days, "comparável", "comparáveis")}`,
        m.total.count ? formatPairs(m.total.pairs) : "-",
        m.total.count ? formatMoney(m.total.revenue) : "-",
        m.total.count ? formatMoney(m.total.ads) : "-",
        m.total.metrics ? formatMetric("roas", m.total.metrics.roas) : "-",
        m.total.metrics ? formatMetric("adsPerPair", m.total.metrics.adsPerPair) : "-",
        c.available ? formatVariation(c.tenthsOfPercent) : "Sem base",
      ];
    }),
  );
  heading("Detalhamento dos lançamentos");
  table(
    ["Data", "Marketplace", PAIRS, REVENUE, ADS, ROAS],
    [25, 49, 22, 34, 33, 19],
    [...summary.rows]
      .sort((a, b) => a.date.localeCompare(b.date) || a.marketplaceId.localeCompare(b.marketplaceId))
      .map(r => [
        formatWeekDay(r.date),
        marketplaceName(base.marketplaces.find(m => m.id === r.marketplaceId)),
        formatPairs(r.pairsSold),
        formatMoney(r.revenueCents),
        formatMoney(r.adsSpendCents),
        r.adsSpendCents
          ? formatMetric("roas", {
              defined: true,
              value: { num: BigInt(r.revenueCents), den: BigInt(r.adsSpendCents) },
            })
          : "-",
      ]),
  );
  heading("Critérios de leitura");
  paragraph(
    "Dados digitados manualmente, separados do fechamento mensal. As médias dividem os totais pelos dias que possuem registros, inclusive dias zerados explicitamente. A cobertura informa os dias faltantes. Dias futuros ou parciais dependem da qualidade dos totais informados.",
    8,
  );
  paragraph(
    "Retorno s/ Ads (ROAS Global) = faturamento total informado / Ads. Não mede receita atribuída exclusivamente aos anúncios. Ads por par = investimento em anúncios / pares vendidos. Não inclui custo do produto, taxas, margem ou lucro. Divisões sem base aparecem como traço. Uma alta ou queda não identifica sua causa.",
    8,
  );
  paragraph(`Emitido em ${now.toLocaleString("pt-BR")}. Cliente: ${client.name}. Escopo: ${scopeName}.`, 8);
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...COLORS.line);
    doc.line(margin, 283, margin + width, 283);
    color("muted");
    text("Controle de Vendas & Ads · Dados informados manualmente", margin, 289, 7);
    text(`${page} / ${pages}`, margin + width, 289, 7, false, "right");
  }
  return doc.output("blob");

  function table(headers: string[], widths: number[], rows: string[][]) {
    const row = (cells: string[], head = false) => {
      doc.setFont("helvetica", head ? "bold" : "normal");
      doc.setFontSize(head ? 7.5 : 8);
      const lines = cells.map((cell, i) => doc.splitTextToSize(clean(cell), widths[i]! - 4) as string[]);
      const height = Math.max(...lines.map(l => l.length)) * 3.7 + 5;
      if (y + height > bottom) {
        doc.addPage();
        header();
        row(headers, true);
      }
      if (head) {
        doc.setFillColor(...COLORS.pale);
        doc.rect(margin, y - 4, width, height, "F");
      }
      let x = margin;
      lines.forEach((list, i) => {
        color(head ? "muted" : "ink");
        const left = i < 1 || headers[i] === "Marketplace";
        doc.setFont("helvetica", head ? "bold" : "normal");
        doc.setFontSize(head ? 7.5 : 8);
        doc.text(list, left ? x + 2 : x + widths[i]! - 2, y, { align: left ? "left" : "right" });
        x += widths[i]!;
      });
      y += height;
      doc.setDrawColor(...COLORS.line);
      doc.line(margin, y - 4, margin + width, y - 4);
    };
    ensure(20);
    row(headers, true);
    for (const cells of rows) row(cells);
    y += 7;
  }
  function chart(title: string, id: "pairs" | "revenue" | "ads") {
    ensure(68);
    color("ink");
    text(title, margin, y, 10, true);
    y += 5;
    const max = summary.daily.reduce((v, d) => (d.total[id] > v ? d.total[id] : v), 1n);
    const top = y + 8,
      baseline = top + 31,
      col = width / 7;
    doc.setDrawColor(...COLORS.line);
    doc.line(margin, baseline, margin + width, baseline);
    summary.daily.forEach((day, i) => {
      const center = margin + col * (i + 0.5),
        value = day.total[id];
      if (day.total.count && value > 0n) {
        const height = (31 * Number(value)) / Number(max);
        const [r, g, b] = id === "ads" ? COLORS.lavender : COLORS.green;
        doc.setFillColor(r, g, b);
        doc.roundedRect(center - 6, baseline - height, 12, height, 0.7, 0.7, "F");
      }
      const label = !day.total.count ? "Não informado" : id === "pairs" ? formatPairs(value) : formatMoney(value);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      const labelLines = doc.splitTextToSize(clean(label), col - 2);
      color("muted");
      doc.text(labelLines, center, top - 4, { align: "center" });
      text(`${weekdayLabel(day.date)} ${day.date.slice(8)}`, center, baseline + 5, 7.5, false, "center");
    });
    y = baseline + 14;
  }
}
