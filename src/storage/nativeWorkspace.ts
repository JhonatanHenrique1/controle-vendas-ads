import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Workspace } from "../domain/marketplace";
import { localDayKey, localStampKey } from "./backup";
import { exportWorkspace, parseWorkspace } from "./workspaceFormat";

/**
 * Proteções em arquivo do programa instalado (Documentos\Controle de Vendas e Ads), ligadas à
 * tela atual: backup automático do dia, cópia antes de operações que removem ou substituem dados
 * e conferência com o último backup na abertura. Na versão navegador nada aqui é chamado.
 */
export function nativeFiles(): boolean {
  return isTauri();
}

/**
 * Identidade do conteúdo da base (clientes, canais, lançamentos e tetos), sem data de exportação.
 * Independe da ordem das chaves e das linhas: um backup antigo v2 e a mesma base em v3 são iguais.
 */
export function workspaceKey(base: Workspace): string {
  const sorted = (rows: unknown[][]) => rows.map(row => JSON.stringify(row)).sort();
  return JSON.stringify([
    sorted(base.clients.map(c => [c.id, c.name])),
    sorted(base.marketplaces.map(m => [m.id, m.clientId, m.name, m.kind])),
    sorted(
      base.records.map(r => [
        r.clientId,
        r.marketplaceId,
        r.year,
        r.month,
        r.pairsSold,
        r.revenueCents,
        r.adsSpendCents,
        r.throughDay ?? null,
      ]),
    ),
    ...(base.pricingLinks ? [sorted(Object.entries(base.pricingLinks))] : []),
    sorted(
      Object.entries(base.limits).map(([key, limit]) => [
        key,
        typeof limit === "number" ? limit : ["percent", limit.units],
      ]),
    ),
    sorted(
      base.dailyRecords.map(r => [r.clientId, r.marketplaceId, r.date, r.pairsSold, r.revenueCents, r.adsSpendCents]),
    ),
    // Só quando existem: uma base sem metas continua igual às cópias antigas.
    ...(base.goals && Object.keys(base.goals).length > 0 ? [sorted(Object.entries(base.goals))] : []),
  ]);
}

type LatestBackup = { readonly fileName: string; readonly modifiedAt: Date; readonly content: string };

/** Cópia automática diária mais recente, ou `null` se ainda não houver nenhuma. */
export async function readLatestBackup(): Promise<LatestBackup | null> {
  const latest = await invoke<[string, number, string] | null>("read_latest_backup");
  if (latest === null) return null;
  const [fileName, modifiedMs, content] = latest;
  return { fileName, modifiedAt: new Date(modifiedMs), content };
}

export type LatestCheck =
  | { readonly status: "none" }
  | { readonly status: "same"; readonly fileName: string; readonly modifiedAt: Date }
  | {
      readonly status: "different";
      readonly fileName: string;
      readonly modifiedAt: Date;
      readonly content: string;
      readonly backup: Workspace;
    }
  | { readonly status: "unreadable"; readonly fileName: string; readonly content: string };

/** Compara a base aberta com o conteúdo do último backup (aceita backups antigos v2). */
export function compareBackupContent(
  base: Workspace | null,
  fileName: string,
  modifiedAt: Date,
  content: string,
): LatestCheck {
  const parsed = parseWorkspace(content);
  if (!parsed.ok) return { status: "unreadable", fileName, content };
  return base !== null && workspaceKey(parsed.base) === workspaceKey(base)
    ? { status: "same", fileName, modifiedAt }
    : { status: "different", fileName, modifiedAt, content, backup: parsed.base };
}

export async function compareWithLatestBackup(base: Workspace | null): Promise<LatestCheck> {
  const latest = await readLatestBackup();
  return latest === null
    ? { status: "none" }
    : compareBackupContent(base, latest.fileName, latest.modifiedAt, latest.content);
}

export async function saveDailyBackup(base: Workspace, now: Date = new Date()): Promise<string> {
  return invoke<string>("save_auto_backup", { day: localDayKey(now), content: exportWorkspace(base, now, false) });
}

/** `content` é a base atual (JSON) antes da operação; `reason` é um código fixo, sem dados. */
export async function saveSnapshotBefore(content: string, reason: string, now: Date = new Date()): Promise<string> {
  return invoke<string>("save_snapshot", { stamp: localStampKey(now), reason, content });
}

/** Texto bruto de uma base ilegível, guardado sem alteração antes de substituí-la. */
export async function saveRawQuarantine(raw: string, now: Date = new Date()): Promise<string> {
  return invoke<string>("save_quarantine", { stamp: localStampKey(now), raw });
}

type BackupOutcome = { status: "saved"; at: Date } | { status: "failed"; reason: string };

/** Um arquivo em gravação e, no máximo, a próxima base mais recente. */
export function createDailyBackupQueue(
  write: (base: Workspace) => Promise<unknown>,
  report: (outcome: BackupOutcome) => void,
) {
  let written: string | null = null;
  let active: string | null = null;
  let pending: { base: Workspace; key: string } | null = null;
  let failed = false;

  async function drain() {
    while (pending) {
      const job = pending;
      pending = null;
      if (job.key === written) {
        if (failed) {
          failed = false;
          report({ status: "saved", at: new Date() });
        }
        continue;
      }
      active = job.key;
      try {
        await write(job.base);
        written = job.key;
        failed = false;
        report({ status: "saved", at: new Date() });
      } catch (error) {
        failed = true;
        report({ status: "failed", reason: String(error) });
      } finally {
        active = null;
      }
    }
  }

  return {
    remember(key: string) {
      written = key;
    },
    enqueue(base: Workspace, key: string) {
      pending = active === key ? null : { base, key };
      if (active === null) void drain();
    },
  };
}
