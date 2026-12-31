import type { Client, ClientBase, ClientRecord } from "../domain/client";
import { comparePeriods, periodKey } from "../domain/period";
import { isMonthlyRecord, type MonthlyRecord } from "../domain/record";

/** Chave da base atual (formato 4) e, até a migração, dos formatos antigos. */
export const STORAGE_KEY = "controle-vendas-ads";
/** Último formato sem marketplaces; este arquivo só lê os formatos 1 e 2. */
const SCHEMA_VERSION = 2;
export type StorageLike = Pick<Storage, "getItem" | "setItem">;
export type ParseResult = ({ readonly ok: true } & ClientBase) | { readonly ok: false; readonly reason: string };

const LEGACY_CLIENT: Client = { id: "legacy-client", name: "Minha operação" };
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export function getBrowserStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validClientId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value &&
    !CONTROL_CHARACTERS.test(value)
  );
}

function validClientName(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim().length > 0 && value.trim().length <= 80 && !CONTROL_CHARACTERS.test(value)
  );
}

function cleanRecord(record: MonthlyRecord, clientId: string): ClientRecord {
  return {
    clientId,
    year: record.year,
    month: record.month,
    pairsSold: record.pairsSold,
    revenueCents: record.revenueCents,
    adsSpendCents: record.adsSpendCents,
  };
}

function sortRecords(records: readonly ClientRecord[]): ClientRecord[] {
  return [...records].sort((a, b) => comparePeriods(b, a));
}

/** Valida inclusive a migração v1 e devolve apenas campos autorizados. */
function parseBaseDocument(data: unknown, subject: string): ParseResult {
  if (!isObject(data)) return { ok: false, reason: `${subject} não tem o formato esperado.` };
  const { schemaVersion, records } = data;
  if (typeof schemaVersion !== "number") {
    return { ok: false, reason: `${subject} não informa a versão do formato.` };
  }
  if (schemaVersion > SCHEMA_VERSION) {
    return {
      ok: false,
      reason: `Os dados foram gravados por uma versão mais nova deste controle (formato ${schemaVersion}).`,
    };
  }
  if (schemaVersion !== 1 && schemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      reason: `Versão de formato desconhecida (${schemaVersion}).`,
    };
  }
  if (!Array.isArray(records)) {
    return {
      ok: false,
      reason: "A lista de meses salvos está ausente ou corrompida.",
    };
  }

  const clients: Client[] = [];
  const ids = new Set<string>();
  if (schemaVersion === 1) {
    clients.push({ ...LEGACY_CLIENT });
    ids.add(LEGACY_CLIENT.id);
  } else {
    if (!Array.isArray(data.clients)) {
      return {
        ok: false,
        reason: "A lista de clientes está ausente ou corrompida.",
      };
    }
    for (const [index, client] of data.clients.entries()) {
      if (!isObject(client) || !validClientId(client.id) || !validClientName(client.name)) {
        return {
          ok: false,
          reason: `O cliente ${index + 1} tem dados inválidos. Use um nome de até 80 caracteres.`,
        };
      }
      if (ids.has(client.id)) {
        return {
          ok: false,
          reason: `O cliente ${index + 1} aparece mais de uma vez.`,
        };
      }
      ids.add(client.id);
      clients.push({ id: client.id, name: client.name.trim() });
    }
  }

  const normalized: ClientRecord[] = [];
  const seen = new Set<string>();
  for (const [index, record] of records.entries()) {
    if (!isMonthlyRecord(record)) {
      return {
        ok: false,
        reason: `O registro ${index + 1} tem valores inválidos.`,
      };
    }
    const candidate = record as MonthlyRecord & { clientId?: unknown };
    const clientId = schemaVersion === 1 ? LEGACY_CLIENT.id : candidate.clientId;
    if (!validClientId(clientId) || !ids.has(clientId)) {
      return {
        ok: false,
        reason: `O registro ${index + 1} não pertence a um cliente válido.`,
      };
    }
    // JSON da tupla evita colisões se um ID importado contiver separadores.
    const key = JSON.stringify([clientId, periodKey(record)]);
    if (seen.has(key)) {
      return {
        ok: false,
        reason: `A competência ${periodKey(record)} aparece mais de uma vez para o mesmo cliente.`,
      };
    }
    seen.add(key);
    normalized.push(cleanRecord(record, clientId));
  }
  return { ok: true, clients, records: sortRecords(normalized) };
}

export function parseRecordsJson(raw: string, subject = "O conteúdo salvo"): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, reason: `${subject} não é um JSON válido.` };
  }
  return parseBaseDocument(data, subject);
}
