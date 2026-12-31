import type { RefObject } from "react";
import { GENERAL, type Workspace } from "../domain/marketplace";
import type { Draft } from "../domain/monthDraft";
import type { Period } from "../domain/period";
import { STORAGE_KEY, type StorageLike } from "../storage/base";
import { nativeFiles, saveRawQuarantine, saveSnapshotBefore } from "../storage/nativeWorkspace";
import { loadWorkspace, type WorkspaceLoad } from "../storage/workspace";
import type { WorkspaceResult } from "../storage/workspaceFormat";
import { BACKUP_FOLDER } from "./texts";

/** O que está aberto na tela mensal e o que ainda não foi salvo. */
export type OpenView = {
  clientId: string | null;
  marketId: string;
  period: Period;
  draft: Draft;
  formDirty: boolean;
  dirty: boolean;
};

export const UNDO = "desfazer";
const CHANGED_MEANWHILE = "A base ou o formulário mudou durante a cópia. Confira os valores e confirme novamente.";
const TOO_LATE = "Os dados mudaram depois dessa operação, e ela não pode mais ser desfeita. Nada foi alterado.";

export const rawOf = (load: WorkspaceLoad) => (load.status === "ready" || load.status === "invalid" ? load.raw : null);

type Protection = {
  storage: StorageLike | null;
  reportSnapshotFailure?: (failed: boolean) => void;
  reason: string;
  /** A base que a pessoa viu ao confirmar. */
  expectedRaw: string | null;
  /** Uma operação por vez: com a trava presa, a chamada é ignorada. */
  lock: RefObject<boolean>;
  view: () => OpenView;
};

/**
 * Programa instalado: grava a cópia em arquivo antes de remover ou substituir dados. A espera da
 * gravação não pode esconder uma mudança, então a base é conferida antes e depois dela.
 * Devolve o motivo quando a operação não acontece.
 */
export async function protectOperation(
  { storage, reason, expectedRaw, lock, view, reportSnapshotFailure }: Protection,
  action: () => void,
): Promise<string | null> {
  if (lock.current) return null;
  const undoing = reason === UNDO;
  lock.current = true;
  try {
    const current = loadWorkspace(storage);
    if (current.status === "unavailable") return current.reason;
    if (rawOf(current) !== expectedRaw)
      return undoing
        ? TOO_LATE
        : "A base mudou desde a confirmação. Confira os valores e confirme a operação novamente.";
    if (nativeFiles()) {
      const started = view();
      try {
        if (current.status === "ready") await saveSnapshotBefore(current.raw, reason);
        else if (current.status === "invalid") await saveRawQuarantine(current.raw);
        if (current.status === "ready" || current.status === "invalid") reportSnapshotFailure?.(false);
      } catch {
        reportSnapshotFailure?.(true);
        return `Não foi possível guardar a cópia de segurança em ${BACKUP_FOLDER}. Nada foi alterado.`;
      }
      if (storage?.getItem(STORAGE_KEY) !== expectedRaw) return undoing ? TOO_LATE : CHANGED_MEANWHILE;
      // Desfazer mantém o rascunho na tela ou o separa; as outras operações descartam o que foi digitado.
      const now = view();
      const sameForm =
        now.draft === started.draft &&
        now.dirty === started.dirty &&
        now.period === started.period &&
        now.clientId === started.clientId &&
        now.marketId === started.marketId;
      if (!undoing && !sameForm) return CHANGED_MEANWHILE;
    }
    action();
    return null;
  } catch {
    return "Não foi possível conferir a base antes da operação. Tente novamente.";
  } finally {
    lock.current = false;
  }
}

/** A base antes e depois da operação, ou `null` quando não há o que desfazer. */
export function undoPoint(result: WorkspaceResult, before: string | null): { before: string; after: string } | null {
  if (!result.ok || before === null) return null;
  const after = JSON.stringify(result.base);
  return after === before ? null : { before, after };
}

/** O cliente ou o marketplace aberto não existe nesta base. */
export function viewIsGone(base: Workspace, { clientId, marketId }: Pick<OpenView, "clientId" | "marketId">): boolean {
  return (
    clientId !== null &&
    (!base.clients.some(c => c.id === clientId) ||
      (marketId !== GENERAL && !base.marketplaces.some(m => m.id === marketId)))
  );
}

/** Depois de desfazer: `reselect` volta ao que estava aberto antes; `rescue` guarda o rascunho sem lugar. */
export function afterUndo(restored: Workspace, view: OpenView): { reselect: boolean; rescue: Draft | null } {
  const gone = viewIsGone(restored, view);
  // Sem cliente aberto não há formulário a preservar, mesmo com um rascunho no aviso.
  return {
    reselect: gone || view.clientId === null || !view.dirty,
    rescue: gone && view.formDirty ? view.draft : null,
  };
}
