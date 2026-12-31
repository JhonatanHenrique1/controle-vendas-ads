import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Workspace } from "../domain/marketplace";
import {
  compareWithLatestBackup,
  createDailyBackupQueue,
  nativeFiles,
  saveDailyBackup,
  saveRawQuarantine,
  saveSnapshotBefore,
  type LatestCheck,
} from "../storage/nativeWorkspace";
import { loadWorkspace, type WorkspaceLoad } from "../storage/workspace";
import type { StorageLike } from "../storage/base";
import { logEvent } from "./eventLog";
import { BACKUP_FOLDER } from "./texts";
import type { ToastKind } from "./useToast";

export type BackupReview = Extract<LatestCheck, { status: "different" | "unreadable" }>;
export type NativeBackupState =
  | { status: "off" | "checking" | "ready" }
  | { status: "saved"; at: Date }
  | { status: "paused" | "failed"; reason: string; detail?: string }
  | { status: "review"; copy: BackupReview };

type Input = {
  storage: StorageLike | null;
  base: Workspace;
  load: WorkspaceLoad;
  /** Trava comum às operações que copiam arquivos antes de gravar. */
  busy: RefObject<boolean>;
  show: (text: string, kind?: ToastKind) => void;
};

/**
 * Cópia diária do programa instalado. Na abertura compara a base com a cópia mais recente; só
 * depois disso cada base salva passa a ser gravada. Na versão navegador fica em "off".
 */
export function useNativeBackup({ storage, base, load, busy, show }: Input) {
  const [state, setState] = useState<NativeBackupState>(() => ({ status: nativeFiles() ? "checking" : "off" }));
  const queue = useMemo(
    () =>
      createDailyBackupQueue(saveDailyBackup, outcome =>
        setState(
          outcome.status === "saved"
            ? outcome
            : {
                status: "failed",
                reason: `Seus lançamentos estão salvos no programa. Só a cópia em ${BACKUP_FOLDER} não foi gravada.`,
                detail: outcome.reason,
              },
        ),
      ),
    [],
  );
  const latestBase = useRef(base);
  latestBase.current = base;

  useEffect(() => {
    if (state.status !== "checking") return;
    let alive = true;
    const opened = load.status === "ready" || load.status === "absent" ? latestBase.current : null;
    void compareWithLatestBackup(opened)
      .then(check => {
        if (!alive) return;
        if (check.status === "different" || check.status === "unreadable") {
          void logEvent(check.status === "different" ? "recuperacao-oferecida" : "copia-invalida");
          setState({ status: "review", copy: check });
          return;
        }
        if (opened === null) {
          setState({
            status: "paused",
            reason: "A base salva está indisponível e não foi encontrada uma cópia automática para restaurar.",
          });
          return;
        }
        if (check.status === "same" || opened.clients.length === 0) queue.remember(JSON.stringify(opened));
        setState(check.status === "same" ? { status: "saved", at: check.modifiedAt } : { status: "ready" });
      })
      .catch(error => {
        if (alive)
          setState({
            status: "paused",
            reason: "Não foi possível ler o último backup automático. Enquanto isso, nenhuma cópia nova é gravada.",
            detail: String(error),
          });
      });
    return () => {
      alive = false;
    };
  }, [state.status, load.status, queue]);

  const active = state.status === "ready" || state.status === "saved" || state.status === "failed";
  useEffect(() => {
    if (active && load.status === "ready") queue.enqueue(base, JSON.stringify(base));
  }, [base, load.status, active, queue]);

  async function keepCurrent(review: BackupReview) {
    if (busy.current) return;
    busy.current = true;
    try {
      const current = loadWorkspace(storage);
      if (current.status !== "ready") {
        show("Restaure uma base legível antes de retomar o backup automático.", "error");
        return;
      }
      const latest = await compareWithLatestBackup(current.base);
      if (latest.status === "different" || latest.status === "unreadable") {
        if (latest.fileName !== review.fileName || latest.content !== review.content) {
          setState({ status: "review", copy: latest });
          show("A cópia automática mudou. Confira o novo arquivo antes de decidir.", "info");
          return;
        }
        if (latest.status === "different") await saveSnapshotBefore(latest.content, "backup-diferente");
        else await saveRawQuarantine(latest.content);
        void logEvent("recuperacao-recusada");
      }
      if (latest.status === "same") queue.remember(JSON.stringify(current.base));
      setState({ status: "ready" });
    } catch {
      show("Não foi possível preservar a cópia anterior. Confira a pasta Documentos e tente novamente.", "error");
    } finally {
      busy.current = false;
    }
  }

  /** Depois de uma falha grava de novo; pausado, refaz a conferência da abertura. */
  function retry() {
    if (state.status === "failed" && load.status === "ready") queue.enqueue(base, JSON.stringify(base));
    else setState({ status: "checking" });
  }

  /** Base trocada por uma restauração enquanto a conferência esperava uma escolha. */
  function recheckAfterRestore() {
    if (nativeFiles() && !active) setState({ status: "checking" });
  }

  return { state, keepCurrent, retry, recheckAfterRestore };
}
