import { marketplaceName, sameAdsLimit, type MarketRecord, type Workspace } from "../domain/marketplace";
import { formatPeriodSentence } from "../domain/period";
import { formatWeekDay, type DailyRecord } from "../domain/weekly";
import { count } from "../ui/texts";

/**
 * O que muda entre a base aberta e uma cópia. `onlyOpen` é o que uma restauração apagaria;
 * `onlyCopy`, o que uma queda do programa pode ter levado.
 */
export type WorkspaceDifferences = {
  readonly onlyOpen: number;
  readonly onlyCopy: number;
  readonly changed: number;
  /** Clientes, marketplaces e tetos. */
  readonly others: readonly string[];
  /** Até três lançamentos, com o que só a cópia tem primeiro. */
  readonly examples: readonly string[];
};

const MAX_EXAMPLES = 3;
type Row = { key: string; values: string; order: string; label: string };

function rows(base: Workspace): Map<string, Row> {
  const clients = new Map(base.clients.map(c => [c.id, c.name]));
  const markets = new Map(base.marketplaces.map(m => [m.id, marketplaceName(m)]));
  const place = (r: { clientId: string; marketplaceId: string }) =>
    `${clients.get(r.clientId) ?? "?"}, ${markets.get(r.marketplaceId) ?? "?"}`;
  const monthly = (r: MarketRecord): Row => ({
    key: JSON.stringify(["mes", r.clientId, r.marketplaceId, r.year, r.month]),
    values: JSON.stringify([r.pairsSold, r.revenueCents, r.adsSpendCents, r.throughDay ?? null]),
    order: `${r.year}-${String(r.month).padStart(2, "0")}-99`,
    label: `${formatPeriodSentence(r)} em ${place(r)}`,
  });
  const daily = (r: DailyRecord): Row => ({
    key: JSON.stringify(["dia", r.clientId, r.marketplaceId, r.date]),
    values: JSON.stringify([r.pairsSold, r.revenueCents, r.adsSpendCents]),
    order: r.date,
    label: `dia ${formatWeekDay(r.date)} em ${place(r)}`,
  });
  return new Map([...base.records.map(monthly), ...base.dailyRecords.map(daily)].map(row => [row.key, row]));
}

function namedDifferences(
  kind: string,
  open: ReadonlyMap<string, string>,
  copy: ReadonlyMap<string, string>,
): string[] {
  const lines: string[] = [];
  for (const [id, name] of open) {
    if (!copy.has(id)) lines.push(`${kind} ${name} (só na base aberta)`);
    else if (copy.get(id) !== name) lines.push(`${kind} ${name} (com outro nome na cópia)`);
  }
  for (const [id, name] of copy) if (!open.has(id)) lines.push(`${kind} ${name} (só na cópia)`);
  return lines;
}

export function workspaceDifferences(open: Workspace, copy: Workspace): WorkspaceDifferences {
  const opened = rows(open),
    copied = rows(copy);
  const newest = (list: Row[]) => list.sort((a, b) => b.order.localeCompare(a.order));
  const onlyCopy = newest([...copied.values()].filter(row => !opened.has(row.key)));
  const onlyOpen = newest([...opened.values()].filter(row => !copied.has(row.key)));
  const changed = newest(
    [...copied.values()].filter(row => opened.has(row.key) && opened.get(row.key)!.values !== row.values),
  );

  const clientNames = (base: Workspace) => new Map(base.clients.map(c => [c.id, c.name]));
  // Marketplaces de um cliente que só existe de um lado já estão contados no próprio cliente.
  const shared = new Set(open.clients.filter(c => copy.clients.some(other => other.id === c.id)).map(c => c.id));
  const marketNames = (base: Workspace) =>
    new Map(
      base.marketplaces
        .filter(m => shared.has(m.clientId))
        .map(m => [m.id, `${marketplaceName(m)} de ${open.clients.find(c => c.id === m.clientId)!.name}`]),
    );
  const limits = new Set([...Object.keys(open.limits), ...Object.keys(copy.limits)]);
  const differentLimits = [...limits].filter(key => !sameAdsLimit(open.limits[key], copy.limits[key])).length;
  const goals = new Set([...Object.keys(open.goals ?? {}), ...Object.keys(copy.goals ?? {})]);
  const differentGoals = [...goals].filter(key => open.goals?.[key] !== copy.goals?.[key]).length;
  return {
    onlyOpen: onlyOpen.length,
    onlyCopy: onlyCopy.length,
    changed: changed.length,
    others: [
      ...namedDifferences("cliente", clientNames(open), clientNames(copy)),
      ...namedDifferences("marketplace", marketNames(open), marketNames(copy)),
      ...(differentLimits ? [count(differentLimits, "teto de Ads diferente", "tetos de Ads diferentes")] : []),
      ...(differentGoals ? [count(differentGoals, "meta do mês diferente", "metas do mês diferentes")] : []),
    ],
    examples: [
      ...onlyCopy.map(row => `${row.label} (só na cópia)`),
      ...changed.map(row => `${row.label} (valores diferentes)`),
      ...onlyOpen.map(row => `${row.label} (só na base aberta)`),
    ].slice(0, MAX_EXAMPLES),
  };
}

export function describeDifferences({ onlyOpen, onlyCopy, changed, others, examples }: WorkspaceDifferences): string {
  const groups = (
    [
      [onlyCopy, "só na cópia"],
      [onlyOpen, "só na base aberta"],
      [changed, "com valores diferentes"],
    ] as const
  ).filter(([total]) => total > 0);
  const parts = groups.map(([total, where], index) =>
    index === 0 ? `${count(total, "lançamento", "lançamentos")} ${where}` : `${total} ${where}`,
  );
  const records = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}` : parts[0];
  const sentences = [records ?? "Os lançamentos são iguais"];
  if (others.length) sentences.push(`${records ? "Também muda" : "Muda"}: ${others.join("; ")}`);
  if (examples.length) sentences.push(`${examples.length === 1 ? "Exemplo" : "Exemplos"}: ${examples.join("; ")}`);
  return `${sentences.join(". ")}.`;
}
