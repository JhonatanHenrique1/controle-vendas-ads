import { goalKey } from "../domain/goal";
import { GENERAL, isAdsLimit, limitKey, type Marketplace, type Workspace } from "../domain/marketplace";
import { comparePeriods, isValidPeriod } from "../domain/period";
import { isMonthlyRecord, MAX_CENTS } from "../domain/record";
import { isDailyRecord } from "../domain/weekly";
import { BACKUP_APP, MAX_BACKUP_BYTES } from "./backup";
import { parseRecordsJson } from "./base";

/** Formato da base: criação, leitura de qualquer versão, validação e texto do backup. */
export const WORKSPACE_VERSION = 6;
/** Início da mensagem de base gravada por versão mais nova: a tela não oferece apagá-la. */
export const NEWER_VERSION = "Os dados foram gravados por uma versão mais nova deste controle";
export type WorkspaceResult = { ok: true; base: Workspace; sourceVersion: number } | { ok: false; reason: string };

export const bad = (reason: string): WorkspaceResult => ({ ok: false, reason });
const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const validText = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const validId = (v: unknown): v is string => validText(v, 256) && v.trim() === v;
const validLimit = (v: unknown): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= MAX_CENTS;

const bytes = new TextEncoder();
export const byteLength = (text: string): number => bytes.encode(text).byteLength;

export const emptyWorkspace = (): Workspace => ({
  schemaVersion: WORKSPACE_VERSION,
  clients: [],
  marketplaces: [],
  records: [],
  limits: {},
  dailyRecords: [],
});

export function newMarketplaces(clientId: string): Marketplace[] {
  const channels = [
    ["shopee", "Shopee"],
    ["meli", "Mercado Livre"],
    ["tiktok", "TikTok Shop"],
  ] as const;
  return [
    { id: `legacy:${clientId}`, clientId, name: "Não separado", kind: "legacy" },
    ...channels.map(([suffix, name]) => ({
      id: `${suffix}:${clientId}`,
      clientId,
      name,
      kind: "marketplace" as const,
    })),
  ];
}

/** Migração v1/v2 é puramente aditiva: cada total antigo recebe o marketplace Não separado. */
export function parseWorkspace(raw: string): WorkspaceResult {
  let value: unknown;
  const json = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  try {
    value = JSON.parse(json);
  } catch {
    return bad("O arquivo não é um JSON válido.");
  }
  if (!object(value)) return bad("O conteúdo não tem o formato esperado.");
  if (value.app !== undefined && value.app !== BACKUP_APP)
    return bad("O arquivo não pertence ao Controle de Vendas & Ads.");
  if (value.schemaVersion === 1 || value.schemaVersion === 2) {
    const parsed = parseRecordsJson(json);
    if (!parsed.ok) return parsed;
    const base: Workspace = {
      ...emptyWorkspace(),
      clients: parsed.clients.map(c => ({ ...c })),
      marketplaces: parsed.clients.flatMap(c => newMarketplaces(c.id)),
      records: parsed.records.map(r => ({ ...r, marketplaceId: `legacy:${r.clientId}` })),
    };
    return { ok: true, base, sourceVersion: value.schemaVersion };
  }
  return validateWorkspace(value);
}

/**
 * Texto para o arquivo recusado em Importar backup. O que nem é backup de Vendas e Ads (PDF, planilha,
 * backup do Precificador) recebe a orientação do que escolher; um backup com problema mantém o motivo.
 * Importar só grava depois da confirmação: um arquivo recusado não altera nada.
 */
export function importRefusal(raw: string, reason: string): string {
  const pick = "Escolha um backup .json exportado em Vendas e Ads. Nenhum dado foi alterado.";
  let value: unknown;
  try {
    value = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
  } catch {
    return pick;
  }
  const ours = object(value) && ["app", "schemaVersion", "clients", "records"].some(key => value[key] !== undefined);
  return ours ? reason : pick;
}

/** Confere tudo e devolve uma base limpa: só os campos conhecidos, com nomes aparados e em ordem. */
export function validateWorkspace(value: Record<string, unknown> | Workspace): WorkspaceResult {
  if (typeof value.schemaVersion === "number" && value.schemaVersion > WORKSPACE_VERSION) {
    return bad(`${NEWER_VERSION} (formato ${value.schemaVersion}). Atualize o controle; nada foi alterado.`);
  }
  if (
    value.schemaVersion !== 3 &&
    value.schemaVersion !== 4 &&
    value.schemaVersion !== 5 &&
    value.schemaVersion !== WORKSPACE_VERSION
  )
    return bad("Versão de dados desconhecida. O conteúdo foi preservado.");
  if (
    !Array.isArray(value.clients) ||
    !Array.isArray(value.marketplaces) ||
    !Array.isArray(value.records) ||
    !object(value.limits)
  ) {
    return bad("Clientes, marketplaces, lançamentos ou limites estão ausentes ou inválidos.");
  }
  const base = emptyWorkspace();
  const clients = new Set<string>();
  const markets = new Map<string, Marketplace>();
  const problem =
    readClients(value.clients, base, clients) ??
    readMarketplaces(value.marketplaces, base, clients, markets) ??
    readDaily(value.schemaVersion === 3 ? [] : value.dailyRecords, base, markets) ??
    readRecords(value.records, base, markets) ??
    readLimits(value.limits, base, clients, markets, value.schemaVersion >= 5) ??
    readGoals(value.goals, base, clients) ??
    readPricingLinks(value.pricingLinks, base, clients, value.schemaVersion);
  return problem === null ? { ok: true, base, sourceVersion: value.schemaVersion } : bad(problem);
}

// Cada leitor confere uma parte, acrescenta o que é válido em `base` e devolve o problema ou `null`.

function readClients(rows: unknown[], base: Workspace, clients: Set<string>): string | null {
  for (const client of rows) {
    if (!object(client) || !validId(client.id) || !validText(client.name, 80) || clients.has(client.id))
      return "Cliente inválido ou duplicado.";
    clients.add(client.id);
    base.clients.push({ id: client.id, name: client.name.trim() });
  }
  return null;
}

function readMarketplaces(
  rows: unknown[],
  base: Workspace,
  clients: Set<string>,
  markets: Map<string, Marketplace>,
): string | null {
  const names = new Set<string>();
  const legacy = new Set<string>();
  for (const market of rows) {
    if (
      !object(market) ||
      !validId(market.id) ||
      market.id === GENERAL ||
      markets.has(market.id) ||
      !validId(market.clientId) ||
      !clients.has(market.clientId) ||
      !validText(market.name, 40) ||
      (market.kind !== "legacy" && market.kind !== "marketplace")
    )
      return "Marketplace inválido, duplicado ou sem cliente válido.";
    const name = market.name.trim();
    const key = JSON.stringify([market.clientId, name.toLocaleLowerCase("pt-BR")]);
    if (names.has(key)) return "Dois marketplaces do mesmo cliente têm o mesmo nome.";
    names.add(key);
    if (market.kind === "legacy") {
      if (legacy.has(market.clientId) || name !== "Não separado")
        return "Cada cliente deve ter somente um marketplace Não separado.";
      legacy.add(market.clientId);
    }
    const clean: Marketplace = { id: market.id, clientId: market.clientId, name, kind: market.kind };
    markets.set(clean.id, clean);
    base.marketplaces.push(clean);
  }
  return [...clients].some(id => !legacy.has(id)) ? "Há cliente sem o marketplace de segurança Não separado." : null;
}

function readDaily(rows: unknown, base: Workspace, markets: Map<string, Marketplace>): string | null {
  if (!Array.isArray(rows)) return "Os lançamentos diários estão ausentes ou inválidos.";
  const seen = new Set<string>();
  for (const row of rows as unknown[]) {
    const market = isDailyRecord(row) ? markets.get(row.marketplaceId) : undefined;
    if (!isDailyRecord(row) || market?.clientId !== row.clientId || market.kind !== "marketplace") {
      return "Lançamento diário inválido ou sem marketplace do mesmo cliente.";
    }
    const { clientId, marketplaceId, date, pairsSold, revenueCents, adsSpendCents } = row;
    const key = JSON.stringify([clientId, marketplaceId, date]);
    if (seen.has(key)) return "O mesmo dia aparece mais de uma vez para um marketplace.";
    seen.add(key);
    base.dailyRecords.push({ clientId, marketplaceId, date, pairsSold, revenueCents, adsSpendCents });
  }
  base.dailyRecords.sort((a, b) => b.date.localeCompare(a.date) || a.marketplaceId.localeCompare(b.marketplaceId));
  return null;
}

function readRecords(rows: unknown[], base: Workspace, markets: Map<string, Marketplace>): string | null {
  const seen = new Set<string>();
  /** Total de cada mês do cliente: só um dos dois tipos, e dentro do que se soma sem perder centavo. */
  const months = new Map<string, { kind: Marketplace["kind"]; sums: [number, number, number] }>();
  for (const row of rows) {
    if (!object(row)) return "Lançamento inválido.";
    const { clientId, marketplaceId } = row;
    const market = validId(marketplaceId) ? markets.get(marketplaceId) : undefined;
    if (!isMonthlyRecord(row) || !validId(marketplaceId) || !validId(clientId) || market?.clientId !== clientId) {
      return "Lançamento inválido ou sem marketplace do mesmo cliente.";
    }
    const { year, month, pairsSold, revenueCents, adsSpendCents, throughDay } = row;
    const key = JSON.stringify([clientId, marketplaceId, year, month]);
    if (seen.has(key)) return "O mesmo mês aparece mais de uma vez para um marketplace.";
    seen.add(key);
    base.records.push({
      clientId,
      marketplaceId,
      year,
      month,
      pairsSold,
      revenueCents,
      adsSpendCents,
      ...(throughDay === undefined ? {} : { throughDay }),
    });
    const monthKey = JSON.stringify([clientId, year, month]);
    const total = months.get(monthKey) ?? { kind: market.kind, sums: [0, 0, 0] };
    if (total.kind !== market.kind) {
      return `A competência ${month}/${year} tem um total em Lançamentos anteriores e também valores por marketplace. Revise o arquivo para evitar a contagem em dobro.`;
    }
    total.sums = [total.sums[0] + pairsSold, total.sums[1] + revenueCents, total.sums[2] + adsSpendCents];
    if (total.sums.some(sum => !Number.isSafeInteger(sum)))
      return "O total consolidado excede o limite seguro de cálculo.";
    months.set(monthKey, total);
  }
  base.records.sort((a, b) => comparePeriods(b, a));
  return null;
}

function readLimits(
  limits: Record<string, unknown>,
  base: Workspace,
  clients: Set<string>,
  markets: Map<string, Marketplace>,
  allowPercent: boolean,
): string | null {
  for (const [key, limit] of Object.entries(limits)) {
    let tuple: unknown;
    try {
      tuple = JSON.parse(key);
    } catch {
      return "Identificação de limite inválida.";
    }
    if (!Array.isArray(tuple) || tuple.length !== 4) return "Identificação de limite inválida.";
    const [client, year, month, market] = tuple;
    const validScope = clients.has(client) && (market === GENERAL || markets.get(market)?.clientId === client);
    if (
      !validScope ||
      !isValidPeriod({ year, month }) ||
      !isAdsLimit(limit) ||
      (!allowPercent && typeof limit !== "number")
    )
      return "Limite de Ads inválido ou sem marketplace válido.";
    const canonicalKey = limitKey(client, { year, month }, market);
    if (Object.hasOwn(base.limits, canonicalKey)) return "O mesmo teto de Ads aparece mais de uma vez.";
    base.limits[canonicalKey] = typeof limit === "number" ? limit : { mode: "percent", units: limit.units };
  }
  return null;
}

function readGoals(goals: unknown, base: Workspace, clients: Set<string>): string | null {
  if (goals === undefined) return null;
  const invalid = "Meta do mês inválida ou sem cliente válido.";
  if (!object(goals)) return invalid;
  const clean: Record<string, number> = {};
  for (const [key, cents] of Object.entries(goals)) {
    let tuple: unknown;
    try {
      tuple = JSON.parse(key);
    } catch {
      return invalid;
    }
    if (!Array.isArray(tuple) || tuple.length !== 3) return invalid;
    const [client, year, month] = tuple;
    if (!clients.has(client) || !isValidPeriod({ year, month }) || !validLimit(cents) || cents === 0) return invalid;
    clean[goalKey(client, { year, month })] = cents;
  }
  if (Object.keys(clean).length > 0) base.goals = clean;
  return null;
}

function readPricingLinks(value: unknown, base: Workspace, clients: Set<string>, version: number): string | null {
  if (value === undefined) return null;
  const invalid = "Vínculos do Precificador inválidos. Os dados foram preservados.";
  if (version !== WORKSPACE_VERSION || !object(value)) return invalid;
  const entries = Object.entries(value);
  const used = new Set<string>();
  for (const [id, pricingId] of entries) {
    if (!clients.has(id) || !validId(pricingId) || used.has(pricingId)) return invalid;
    used.add(pricingId);
  }
  base.pricingLinks = Object.fromEntries(entries.map(([id, pricingId]) => [id, String(pricingId)]));
  return null;
}

export function exportWorkspace(base: Workspace, now: Date = new Date(), pretty = true): string {
  const checked = validateWorkspace(base);
  if (!checked.ok) throw Error(checked.reason);
  const document = { app: BACKUP_APP, ...checked.base, exportedAt: now.toISOString() };
  if (pretty) {
    const readable = JSON.stringify(document, null, 2) + "\n";
    if (byteLength(readable) <= MAX_BACKUP_BYTES) return readable;
  }
  const compact = JSON.stringify(document) + "\n";
  if (byteLength(compact) > MAX_BACKUP_BYTES) throw Error("A base excede o limite de tamanho dos backups.");
  return compact;
}
