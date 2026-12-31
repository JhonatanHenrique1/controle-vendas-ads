import { formatShare } from "./format";
import { goalProgress } from "./goal";
import type { ClientOverview } from "./home";
import { budgetFor, GENERAL, type Workspace } from "./marketplace";
import type { CalendarDay, Period } from "./period";

export type StatusLevel = "critical" | "attention" | "ok" | "neutral";
export type ClientStatus = { readonly level: StatusLevel; readonly reasons: readonly string[] };

/** Do mais urgente para o menos. Sem teto nem meta, o cliente fica neutro: não há contra o que medir. */
const ORDER: readonly StatusLevel[] = ["critical", "attention", "ok", "neutral"];

/**
 * Semáforo do cliente no mês. Amarelo: Ads a partir de 80% do teto, ou meta até 10 pontos atrás
 * do ritmo. Vermelho: Ads acima do teto, meta mais de 10 pontos atrás, ou mês fechado abaixo da meta.
 */
export function clientStatus(base: Workspace, clientId: string, period: Period, today: CalendarDay): ClientStatus {
  const found: { level: StatusLevel; text: string }[] = [];
  let measured = false;

  const goal = goalProgress(base, clientId, period, today);
  if (goal) {
    measured = true;
    if (goal.state === "missed") found.push({ level: "critical", text: "Mês fechado abaixo da meta" });
    else if (goal.pace === "far") found.push({ level: "critical", text: "Meta mais de 10 pontos atrás do ritmo" });
    else if (goal.pace === "near") found.push({ level: "attention", text: "Meta atrás do ritmo do mês" });
  }

  const budget = budgetFor(base, clientId, GENERAL, period, today);
  if (budget.kind === "ready" && budget.consumption) {
    measured = true;
    const { num, den } = budget.consumption;
    if (num > den) found.push({ level: "critical", text: `Ads acima do teto (${formatShare(budget.consumption)})` });
    else if (num * 5n >= den * 4n)
      found.push({ level: "attention", text: `Ads em ${formatShare(budget.consumption)} do teto` });
  }

  found.sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
  return { level: found[0]?.level ?? (measured ? "ok" : "neutral"), reasons: found.map(item => item.text) };
}

export type HomeSort = "registered" | "urgency" | "revenue" | "drop" | "adsShare";

const revenueChange = (item: ClientOverview): number => {
  const change = item.view.variations?.revenue;
  return change?.available ? Number(change.tenthsOfPercent) : Infinity;
};
const share = (item: ClientOverview): number => (item.share ? Number(item.share.num) / Number(item.share.den) : -1);

/** Ordena sem mexer na lista original; empates mantêm a ordem do cadastro. */
export function sortOverviews(
  items: readonly ClientOverview[],
  mode: HomeSort,
  levelOf: (clientId: string) => StatusLevel,
): ClientOverview[] {
  const list = [...items];
  if (mode === "registered") return list;
  const compare: Record<Exclude<HomeSort, "registered">, (a: ClientOverview, b: ClientOverview) => number> = {
    // Vermelho antes de amarelo; dentro da mesma cor, a maior queda de faturamento primeiro.
    urgency: (a, b) =>
      ORDER.indexOf(levelOf(a.client.id)) - ORDER.indexOf(levelOf(b.client.id)) || revenueChange(a) - revenueChange(b),
    revenue: (a, b) => (b.view.record?.revenueCents ?? -1) - (a.view.record?.revenueCents ?? -1),
    drop: (a, b) => revenueChange(a) - revenueChange(b),
    adsShare: (a, b) => share(b) - share(a),
  };
  const by = compare[mode];
  // Infinity − Infinity é NaN: sem variação dos dois lados conta como empate.
  return list.sort((a, b) => by(a, b) || 0);
}
