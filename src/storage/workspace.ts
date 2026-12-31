import { goalKey } from "../domain/goal";
import { GENERAL, isAdsLimit, limitKey, type AdsLimit, type MarketRecord, type Workspace } from "../domain/marketplace";
import { isValidPeriod, samePeriod, type Period } from "../domain/period";
import { isMonthlyRecord, MAX_CENTS, sameRecordValues } from "../domain/record";
import { dailySignature, isDailyRecord, isIsoDay, shiftDay, weekStart, type DailyRecord } from "../domain/weekly";
import { MAX_BACKUP_BYTES } from "./backup";
import { STORAGE_KEY, type StorageLike } from "./base";
import {
  bad,
  byteLength,
  emptyWorkspace,
  newMarketplaces,
  NEWER_VERSION,
  parseWorkspace,
  validateWorkspace,
  validText,
  WORKSPACE_VERSION,
  type WorkspaceResult,
} from "./workspaceFormat";

/** Leitura e gravação da base. Toda mudança passa por `transaction` ou `commitWorkspace`. */
export const SAFETY_KEY = "controle-vendas-ads-seguranca-v3";
const CHANGED = "Os dados mudaram depois da última conferência. Confira os valores e tente novamente.";
export type WorkspaceLoad =
  | { status: "ready"; base: Workspace; raw: string; sourceVersion: number }
  | { status: "absent"; base: Workspace }
  | { status: "invalid"; reason: string; raw: string; newer?: boolean }
  | { status: "unavailable"; reason: string };

export function loadWorkspace(storage: StorageLike | null): WorkspaceLoad {
  if (!storage) return { status: "unavailable", reason: "Não foi possível abrir o armazenamento dos dados." };
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { status: "unavailable", reason: "Não foi possível ler o armazenamento." };
  }
  if (raw === null) return { status: "absent", base: emptyWorkspace() };
  const parsed = parseWorkspace(raw);
  if (parsed.ok) return { status: "ready", ...parsed, raw };
  return { status: "invalid", reason: parsed.reason, raw, newer: parsed.reason.startsWith(NEWER_VERSION) };
}

/** Operações que removem ou trocam dados: guardam antes uma cópia neste armazenamento. */
const protectedReasons = new Set([
  "importar",
  "cadastro-unificado",
  "excluir-cliente",
  "excluir-marketplace",
  "excluir-mes",
  "excluir-dia",
  "distribuir-mes",
  "zerar",
  "mover-nao-separado",
]);

/** Guarda o estado anterior antes de migrar ou substituir dados. Falha na proteção impede a escrita. */
export function commitWorkspace(
  storage: StorageLike | null,
  base: Workspace,
  reason: string,
  expectedRaw: string | null,
  allowInvalid = false,
): WorkspaceResult {
  const previous = loadWorkspace(storage);
  if (!storage || previous.status === "unavailable") return bad("Armazenamento indisponível.");
  const raw = previous.status === "absent" ? null : previous.raw;
  if (raw !== expectedRaw) return bad(CHANGED);
  if (previous.status === "invalid" && !allowInvalid)
    return bad("A base salva está ilegível e foi preservada. Importe um backup para recuperá-la.");
  return commitAgainst(
    storage,
    base,
    reason,
    raw,
    previous.status === "ready" && previous.sourceVersion < WORKSPACE_VERSION,
  );
}

/** Acrescenta uma cópia às cinco últimas. Sem espaço, descarta as mais antigas antes de desistir. */
function keepSafetyCopy(storage: StorageLike, reason: string, raw: string): string | null {
  const stored: unknown = JSON.parse(storage.getItem(SAFETY_KEY) || "[]");
  if (!Array.isArray(stored))
    return "Não foi possível ler as cópias de segurança locais. Exporte seus dados antes de continuar.";
  const copies = [...stored, { at: new Date().toISOString(), reason, raw }].slice(-5);
  for (;;) {
    const text = JSON.stringify(copies);
    try {
      storage.setItem(SAFETY_KEY, text);
      return storage.getItem(SAFETY_KEY) === text
        ? null
        : "Não foi possível confirmar a cópia de segurança. Nenhum lançamento foi alterado.";
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "QuotaExceededError" || copies.length === 1) throw error;
      copies.shift();
    }
  }
}

function commitAgainst(
  storage: StorageLike,
  base: Workspace,
  reason: string,
  expectedRaw: string | null,
  migrating: boolean,
): WorkspaceResult {
  const checked = validateWorkspace(base);
  if (!checked.ok) return checked;
  try {
    const current = storage.getItem(STORAGE_KEY);
    if (current !== expectedRaw) return bad(CHANGED);
    const serialized = JSON.stringify(checked.base);
    if (current === serialized) return checked;
    // Reserva os bytes do identificador e do horário para o backup compacto.
    if (byteLength(serialized) > MAX_BACKUP_BYTES - 128) {
      return bad("A base excede o limite de tamanho dos backups. Exporte uma cópia antes de reduzir a base.");
    }
    if (current !== null && (migrating || protectedReasons.has(reason))) {
      const problem = keepSafetyCopy(storage, reason, current);
      if (problem) return bad(problem);
    }
    if (storage.getItem(STORAGE_KEY) !== expectedRaw)
      return bad("Outra janela alterou a base durante a operação. Tente novamente.");
    storage.setItem(STORAGE_KEY, serialized);
    if (storage.getItem(STORAGE_KEY) !== serialized)
      return bad("A gravação não pôde ser confirmada. Seu rascunho foi mantido.");
    return checked;
  } catch {
    return bad(
      "Não foi possível proteger ou salvar os dados. O armazenamento pode estar cheio ou bloqueado. Seu rascunho foi mantido.",
    );
  }
}

/**
 * Desfaz uma exclusão, distribuição, mudança de canal ou importação. `previousRaw` é a base lida
 * logo antes dela e `expectedRaw`, como ela a deixou: se algo mudou depois, nada é restaurado.
 */
export function undoLastChange(storage: StorageLike | null, previousRaw: string, expectedRaw: string): WorkspaceResult {
  const previous = parseWorkspace(previousRaw);
  return previous.ok ? commitWorkspace(storage, previous.base, "desfazer", expectedRaw) : previous;
}

function transaction(
  storage: StorageLike | null,
  reason: string,
  change: (base: Workspace) => Workspace | string,
): WorkspaceResult {
  if (!storage) return bad("Armazenamento indisponível.");
  const load = loadWorkspace(storage);
  if (load.status === "invalid" || load.status === "unavailable") return bad(load.reason);
  const next = change(load.base);
  if (typeof next === "string") return bad(next);
  if (load.status === "absent") return commitAgainst(storage, next, reason, null, false);
  return commitAgainst(storage, next, reason, load.raw, load.sourceVersion < WORKSPACE_VERSION);
}

export function initializeWorkspace(storage: StorageLike | null): WorkspaceResult {
  return transaction(storage, "migrar", base => base);
}

const GONE = "O cliente ou marketplace foi removido em outra janela.";
const ownsMarket = (base: Workspace, clientId: string, marketId: string) =>
  base.marketplaces.some(m => m.id === marketId && m.clientId === clientId);
/** Canal de verdade do cliente: "Não separado" não recebe diário nem distribuição. */
const ownsChannel = (base: Workspace, clientId: string, marketId: string) =>
  base.marketplaces.some(m => m.id === marketId && m.clientId === clientId && m.kind === "marketplace");
const inScope = (base: Workspace, clientId: string, marketId: string) =>
  base.clients.some(c => c.id === clientId) && (marketId === GENERAL || ownsMarket(base, clientId, marketId));
const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase("pt-BR") === b.trim().toLocaleLowerCase("pt-BR");
const REPEATED_CLIENT = "Já existe um cliente com esse nome.";
const REPEATED_MARKETPLACE = "Já existe um marketplace com esse nome para o cliente.";

export function createWorkspaceClient(storage: StorageLike | null, name: string): WorkspaceResult {
  if (!validText(name, 80)) return bad("Informe um nome de 1 a 80 caracteres.");
  return transaction(storage, "criar-cliente", base => {
    if (base.clients.some(c => sameName(c.name, name))) return REPEATED_CLIENT;
    const id = crypto.randomUUID();
    return {
      ...base,
      clients: [...base.clients, { id, name: name.trim() }],
      marketplaces: [...base.marketplaces, ...newMarketplaces(id)],
    };
  });
}

export function createMarketplace(storage: StorageLike | null, clientId: string, name: string): WorkspaceResult {
  if (!validText(name, 40)) return bad("Informe um nome de 1 a 40 caracteres.");
  return transaction(storage, "criar-marketplace", base => {
    if (!base.clients.some(c => c.id === clientId)) return "Este cliente foi removido em outra janela.";
    if (base.marketplaces.some(m => m.clientId === clientId && sameName(m.name, name))) return REPEATED_MARKETPLACE;
    const market = { id: crypto.randomUUID(), clientId, name: name.trim(), kind: "marketplace" as const };
    return { ...base, marketplaces: [...base.marketplaces, market] };
  });
}

/** Muda só o nome. O identificador fica, então lançamentos, diários e tetos continuam ligados. */
export function renameWorkspaceEntity(
  storage: StorageLike | null,
  kind: "client" | "marketplace",
  id: string,
  name: string,
): WorkspaceResult {
  const max = kind === "client" ? 80 : 40;
  if (!validText(name, max)) return bad(`Informe um nome de 1 a ${max} caracteres.`);
  const rename = <T extends { id: string; name: string }>(rows: T[]) =>
    rows.map(row => (row.id === id ? { ...row, name: name.trim() } : row));
  return transaction(storage, "renomear", base => {
    if (kind === "client") {
      if (!base.clients.some(c => c.id === id)) return "Este cliente foi removido em outra janela.";
      if (base.clients.some(c => c.id !== id && sameName(c.name, name))) return REPEATED_CLIENT;
      return { ...base, clients: rename(base.clients) };
    }
    const market = base.marketplaces.find(m => m.id === id && m.kind === "marketplace");
    if (!market) return "Este marketplace não pode ser renomeado.";
    if (base.marketplaces.some(m => m.id !== id && m.clientId === market.clientId && sameName(m.name, name)))
      return REPEATED_MARKETPLACE;
    return { ...base, marketplaces: rename(base.marketplaces) };
  });
}

type MarketSave = { readonly record: MarketRecord; readonly expected: MarketRecord | null };

export const saveMarketRecord = (
  storage: StorageLike | null,
  record: MarketRecord,
  expected: MarketRecord | null,
): WorkspaceResult => saveMarketRecords(storage, [{ record, expected }]);

/** Grava todos os lançamentos ou nenhum. */
export function saveMarketRecords(storage: StorageLike | null, rows: readonly MarketSave[]): WorkspaceResult {
  return transaction(storage, "salvar-mes", base => {
    let next = base;
    for (const row of rows) {
      const result = withMarketRecord(next, row);
      if (typeof result === "string") return result;
      next = result;
    }
    return next;
  });
}

function withMarketRecord(base: Workspace, { record, expected }: MarketSave): Workspace | string {
  const market = base.marketplaces.find(m => m.id === record.marketplaceId && m.clientId === record.clientId);
  if (!market) return GONE;
  const sameMonth = base.records.filter(r => r.clientId === record.clientId && samePeriod(r, record));
  const exists = sameMonth.find(r => r.marketplaceId === record.marketplaceId) ?? null;
  const unchanged = expected === null ? exists === null : exists !== null && sameRecordValues(exists, expected);
  if (!unchanged)
    return "Este lançamento mudou depois que você começou a digitar. Seu rascunho foi mantido; reabra o mês para conferir.";
  const isLegacy = (id: string) => base.marketplaces.find(m => m.id === id)?.kind === "legacy";
  if (sameMonth.some(r => r !== exists && (market.kind === "legacy" || isLegacy(r.marketplaceId)))) {
    return "Este mês possui um total consolidado. Use Detalhar mês na Visão geral para distribuir os valores sem contar vendas duas vezes.";
  }
  return { ...base, records: [...base.records.filter(r => r !== exists), record] };
}

export function setWorkspaceLimit(
  storage: StorageLike | null,
  clientId: string,
  period: Period,
  marketId: string,
  limit: AdsLimit | null,
): WorkspaceResult {
  return transaction(storage, "limite-ads", base => {
    if (!inScope(base, clientId, marketId)) return GONE;
    if (!isValidPeriod(period) || (limit !== null && !isAdsLimit(limit))) return "O teto de Ads é inválido.";
    const limits = { ...base.limits };
    const key = limitKey(clientId, period, marketId);
    if (limit === null) delete limits[key];
    else limits[key] = limit;
    return { ...base, limits };
  });
}

export function setWorkspaceGoal(
  storage: StorageLike | null,
  clientId: string,
  period: Period,
  cents: number | null,
): WorkspaceResult {
  return transaction(storage, "meta", base => {
    if (!base.clients.some(client => client.id === clientId)) return GONE;
    const valid = cents === null || (Number.isSafeInteger(cents) && cents > 0 && cents <= MAX_CENTS);
    if (!isValidPeriod(period) || !valid) return "A meta precisa ser um valor maior que zero.";
    const goals = { ...base.goals };
    const key = goalKey(clientId, period);
    if (cents === null) delete goals[key];
    else goals[key] = cents;
    return { ...base, goals };
  });
}

export function removeWorkspaceMonth(
  storage: StorageLike | null,
  clientId: string,
  marketId: string,
  period: Period,
): WorkspaceResult {
  return transaction(storage, "excluir-mes", base => {
    if (!isValidPeriod(period) || !inScope(base, clientId, marketId))
      return "O mês, cliente ou marketplace não está mais disponível.";
    const removed = (r: MarketRecord) =>
      r.clientId === clientId && (marketId === GENERAL || r.marketplaceId === marketId) && samePeriod(r, period);
    return { ...base, records: base.records.filter(r => !removed(r)) };
  });
}

export function removeWorkspaceEntity(
  storage: StorageLike | null,
  kind: "client" | "marketplace",
  id: string,
): WorkspaceResult {
  const isClient = kind === "client";
  return transaction(storage, isClient ? "excluir-cliente" : "excluir-marketplace", base => {
    const market = base.marketplaces.find(m => m.id === id);
    if (!isClient && (!market || market.kind === "legacy"))
      return "Não separado preserva o histórico e não pode ser excluído.";
    const removed = new Set(base.marketplaces.filter(m => (isClient ? m.clientId : m.id) === id).map(m => m.id));
    const keepsLimit = ([key]: [string, AdsLimit]) => {
      const [client, , , scope] = JSON.parse(key);
      return isClient ? client !== id : !removed.has(scope);
    };
    return {
      ...base,
      clients: isClient ? base.clients.filter(c => c.id !== id) : base.clients,
      marketplaces: base.marketplaces.filter(m => !removed.has(m.id)),
      records: base.records.filter(r => !removed.has(r.marketplaceId)),
      dailyRecords: base.dailyRecords.filter(r => !removed.has(r.marketplaceId)),
      limits: Object.fromEntries(Object.entries(base.limits).filter(keepsLimit)),
      goals: Object.fromEntries(
        Object.entries(base.goals ?? {}).filter(([key]) => !isClient || JSON.parse(key)[0] !== id),
      ),
      ...(base.pricingLinks && isClient
        ? { pricingLinks: Object.fromEntries(Object.entries(base.pricingLinks).filter(([key]) => key !== id)) }
        : {}),
    };
  });
}

/** Passa todos os meses de "Não separado" do cliente para um canal, sem mudar nenhum total. */
export function moveLegacyRecords(storage: StorageLike | null, clientId: string, targetId: string): WorkspaceResult {
  return transaction(storage, "mover-nao-separado", base => {
    const legacy = base.marketplaces.find(m => m.clientId === clientId && m.kind === "legacy");
    const target = base.marketplaces.find(
      m => m.id === targetId && m.clientId === clientId && m.kind === "marketplace",
    );
    if (!legacy || !target) return "O cliente ou o canal foi removido em outra janela.";
    const moving = base.records.filter(r => r.marketplaceId === legacy.id);
    if (!moving.length) return "Não há meses em Não separado para mover.";
    const clash = moving.find(r => base.records.some(o => o.marketplaceId === target.id && samePeriod(o, r)));
    if (clash)
      return `${target.name} já tem lançamento em ${clash.month}/${clash.year}. Use Detalhar mês nesse mês. Nada foi alterado.`;
    const limits = { ...base.limits };
    for (const [key, cents] of Object.entries(base.limits)) {
      const [client, year, month, scope] = JSON.parse(key);
      if (scope !== legacy.id) continue;
      delete limits[key];
      const moved = limitKey(client, { year, month }, target.id);
      if (limits[moved] === undefined) limits[moved] = cents;
    }
    return {
      ...base,
      limits,
      records: base.records.map(r => (r.marketplaceId === legacy.id ? { ...r, marketplaceId: target.id } : r)),
    };
  });
}

export function recordSetSignature(records: readonly MarketRecord[]): string {
  const rows = records.map(r => [r.marketplaceId, r.pairsSold, r.revenueCents, r.adsSpendCents, r.throughDay ?? null]);
  return JSON.stringify(rows.sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
}

/** Troca o total do mês pelas partes de cada canal, só se as três somas forem iguais às originais. */
export function distributeWorkspaceMonth(
  storage: StorageLike | null,
  clientId: string,
  period: Period,
  distributed: readonly MarketRecord[],
  expectedSignature: string,
): WorkspaceResult {
  return transaction(storage, "distribuir-mes", base => {
    const current = base.records.filter(r => r.clientId === clientId && samePeriod(r, period));
    if (recordSetSignature(current) !== expectedSignature)
      return "Os totais mudaram depois que você abriu Detalhar mês. Reabra para conferir os valores atuais.";
    if (!distributed.length) return "Preencha pelo menos um marketplace, mesmo que os totais sejam zero.";
    const ids = new Set<string>();
    for (const r of distributed) {
      const valid =
        isMonthlyRecord(r) &&
        r.clientId === clientId &&
        samePeriod(r, period) &&
        ownsChannel(base, clientId, r.marketplaceId);
      if (!valid || ids.has(r.marketplaceId)) return "A distribuição tem um marketplace ou valor inválido.";
      ids.add(r.marketplaceId);
    }
    for (const field of ["pairsSold", "revenueCents", "adsSpendCents"] as const) {
      const before = current.reduce((sum, r) => sum + BigInt(r[field]), 0n);
      const after = distributed.reduce((sum, r) => sum + BigInt(r[field]), 0n);
      if (before !== after)
        return "A soma de pares, faturamento e Ads deve ser exatamente igual aos totais originais. Nada foi alterado.";
    }
    // As partes precisam herdar a data dos totais originais.
    const cut = current[0]?.throughDay;
    if (current.some(r => r.throughDay !== cut)) return "Alinhe as datas de corte antes de distribuir estes totais.";
    const parts: MarketRecord[] = distributed.map(({ marketplaceId, pairsSold, revenueCents, adsSpendCents }) => ({
      clientId,
      marketplaceId,
      year: period.year,
      month: period.month,
      pairsSold,
      revenueCents,
      adsSpendCents,
      ...(cut === undefined ? {} : { throughDay: cut }),
    }));
    const legacy = base.marketplaces.find(m => m.clientId === clientId && m.kind === "legacy");
    const limits = { ...base.limits };
    if (legacy && current.some(r => r.marketplaceId === legacy.id)) {
      const previousKey = limitKey(clientId, period, legacy.id);
      const previousLimit = limits[previousKey];
      if (previousLimit !== undefined) {
        for (const part of parts) limits[limitKey(clientId, period, part.marketplaceId)] ??= previousLimit;
        delete limits[previousKey];
      }
    }
    return { ...base, limits, records: [...base.records.filter(r => !current.includes(r)), ...parts] };
  });
}

/** A semana é separada do fechamento mensal. A troca em lote é atômica. */
export function saveWorkspaceWeek(
  storage: StorageLike | null,
  clientId: string,
  marketplaceId: string,
  start: string,
  rows: readonly DailyRecord[],
  expectedSignature: string,
): WorkspaceResult {
  return transaction(storage, "salvar-semana", base => {
    if (!isIsoDay(start) || weekStart(start) !== start || !ownsChannel(base, clientId, marketplaceId))
      return "A semana ou o marketplace não está disponível.";
    const end = shiftDay(start, 6);
    const matches = (r: DailyRecord) =>
      r.clientId === clientId && r.marketplaceId === marketplaceId && r.date >= start && r.date <= end;
    const current = base.dailyRecords.filter(matches);
    if (dailySignature(current) !== expectedSignature) {
      return "Os diários desta semana mudaram depois que você começou a digitar. Copie seu rascunho antes de reabrir a semana para conferir os valores.";
    }
    if (!rows.length) return "Preencha um dia completo, mesmo que os totais sejam zero.";
    const dates = new Set(rows.map(r => r.date));
    if (rows.some(r => !isDailyRecord(r) || !matches(r)) || dates.size !== rows.length)
      return "Há dia, marketplace ou valor inválido na semana.";
    if (current.some(r => !dates.has(r.date)))
      return "Para remover um dia salvo, use Excluir dia. Apagar os campos não exclui o registro.";
    return { ...base, dailyRecords: [...base.dailyRecords.filter(r => !matches(r)), ...rows] };
  });
}

export function removeWorkspaceDay(storage: StorageLike | null, expected: DailyRecord): WorkspaceResult {
  return transaction(storage, "excluir-dia", base => {
    const current = base.dailyRecords.find(
      r => r.clientId === expected.clientId && r.marketplaceId === expected.marketplaceId && r.date === expected.date,
    );
    if (!current || dailySignature([current]) !== dailySignature([expected])) {
      return "Este dia mudou depois que você abriu a semana. Confira os valores antes de excluir.";
    }
    return { ...base, dailyRecords: base.dailyRecords.filter(r => r !== current) };
  });
}
