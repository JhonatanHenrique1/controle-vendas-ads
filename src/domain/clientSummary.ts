import { recordCutoff } from "./cutoff";
import { formatMetric, formatMoney, formatMoneyRatio, formatShare, formatVariation } from "./format";
import { goalProgress } from "./goal";
import { adsShare } from "./home";
import { GENERAL, marketplaceName, savedRecord, scopedRecords, type Workspace } from "./marketplace";
import { buildPerformanceReport, oneSidedNote, reportEstimate, type ReportMetricId } from "./performanceReport";
import { monthLabel, previousPeriod, type CalendarDay, type Period } from "./period";
import { ratio } from "./ratio";
import { findRecord } from "./record";

const NEXT_STEP = "Próximo passo:";
/** Acima de dez vezes o mês anterior, o percentual só diz que a base era mínima. */
const MAX_CHANGE = 9_990n;

/** Marketplace cuja venda por dia mais mudou no sentido do total. */
function driver(base: Workspace, clientId: string, period: Period, today: CalendarDay, up: boolean): string | null {
  let best: { name: string; num: bigint; den: bigint } | null = null;
  for (const market of base.marketplaces.filter(item => item.clientId === clientId)) {
    const now = savedRecord(base, clientId, market.id, period);
    const before = savedRecord(base, clientId, market.id, previousPeriod(period));
    const days = now && recordCutoff(now, today).days;
    const daysBefore = before && recordCutoff(before, today).days;
    if (!days || !daysBefore) continue;
    const change = ratio(
      BigInt(now.revenueCents) * BigInt(daysBefore) - BigInt(before.revenueCents) * BigInt(days),
      days * daysBefore,
    );
    const num = up ? change.num : -change.num;
    if (num > 0n && (!best || num * best.den > best.num * change.den))
      best = { name: marketplaceName(market), num, den: change.den };
  }
  return best?.name ?? null;
}

/** Texto do mês para colar no WhatsApp. Só o que está salvo; o próximo passo fica para a pessoa escrever. */
export function clientSummary(
  base: Workspace,
  clientId: string,
  period: Period,
  today: CalendarDay,
  diagnosis: string | null = null,
): string {
  const report = buildPerformanceReport(base, clientId, GENERAL, { kind: "month", period }, today);
  const before = monthLabel(previousPeriod(period).month).toLowerCase();
  const change = (id: ReportMetricId) => {
    const item = report.changes[id];
    return item.available
      ? ` (${reportEstimate(report, id) ? "≈ " : ""}${formatVariation(item.tenthsOfPercent)} vs ${before})`
      : "";
  };
  const value = (id: ReportMetricId, unit: "revenue" | "pairs" | "ads") =>
    report.values[id] ? formatMetric(unit, report.values[id]) : "—";
  const lines = [
    `*${report.clientName}*`,
    report.periodLabel,
    "",
    `Faturamento: ${value("revenue", "revenue")}${change("revenue")}`,
    `Pares vendidos: ${value("pairs", "pairs")}${change("pairs")}`,
    `Ticket médio por par: ${value("ticketPerPair", "revenue")}`,
    `Gasto em Ads: ${value("ads", "ads")} (${formatShare(adsShare(findRecord(scopedRecords(base, clientId, GENERAL), period)))} do faturamento)`,
  ];

  const goal = goalProgress(base, clientId, period, today);
  if (goal) {
    lines.push(`Meta: ${formatMoney(goal.goalCents)} (${formatShare(ratio(goal.revenueCents, goal.goalCents))})`);
    if (goal.closing) lines.push(`No ritmo atual, o mês fecha em ≈ ${formatMoneyRatio(goal.closing)}`);
  }

  // O diagnóstico vem pronto de quem chama: uma linha dizendo o que puxou o resultado.
  if (diagnosis) lines.push("", diagnosis);

  const markets = report.markets.filter(market => market.values.revenue);
  if (markets.length > 1) {
    lines.push("", "*Por marketplace*");
    for (const market of markets) {
      const item = market.changes.revenue;
      const text =
        item.available && item.tenthsOfPercent <= MAX_CHANGE
          ? ` (${market.estimate ? "≈ " : ""}${formatVariation(item.tenthsOfPercent)})`
          : "";
      const revenue = market.values.revenue!,
        ads = market.values.ads;
      const share =
        revenue.defined && revenue.value.num > 0n && ads?.defined
          ? ` · Ads ${formatShare({ num: ads.value.num * revenue.value.den, den: ads.value.den * revenue.value.num })}`
          : "";
      lines.push(`- ${market.name}: ${formatMetric("revenue", revenue)}${text}${share}`);
    }
    const total = report.changes.revenue;
    if (total.available && total.tenthsOfPercent !== 0n) {
      const up = total.tenthsOfPercent > 0n;
      const name = driver(base, clientId, period, today, up);
      if (name) lines.push("", `O que mais puxou a ${up ? "alta" : "queda"}: ${name}.`);
    }
  }
  const note = oneSidedNote(report.months.at(-1)!);
  if (note) lines.push("", note);
  lines.push("", `${NEXT_STEP} `);
  return lines.join("\n");
}

export const profitLine = (cents: bigint): string =>
  `Lucro estimado: ≈ ${formatMoney(cents)} (referência pelos preços cadastrados)`;

/** Liga ou desliga a linha do lucro sem refazer o texto: o que a pessoa já escreveu continua lá. */
export function withProfitLine(text: string, line: string, include: boolean): string {
  const without = text
    .split("\n\n")
    .filter(block => block !== line)
    .join("\n\n");
  if (!include) return without;
  const at = without.lastIndexOf(`\n\n${NEXT_STEP}`);
  return at < 0 ? `${without.trimEnd()}\n\n${line}` : `${without.slice(0, at)}\n\n${line}${without.slice(at)}`;
}

/** O próximo passo deixado em branco não vai para o cliente. */
export function textToCopy(text: string): string {
  const trimmed = text.trimEnd();
  return trimmed.endsWith(NEXT_STEP) ? trimmed.slice(0, -NEXT_STEP.length).trimEnd() : trimmed;
}
