import { restoreLoss } from "../components/BackupNotices";
import { GENERAL, type Workspace } from "../domain/marketplace";
import { backupFileName, MAX_BACKUP_BYTES } from "../storage/backup";
import { describeDifferences, workspaceDifferences } from "../storage/differences";
import { commitWorkspace, loadWorkspace } from "../storage/workspace";
import { emptyWorkspace, exportWorkspace, importRefusal, parseWorkspace } from "../storage/workspaceFormat";
import { downloadText } from "./download";
import { logEvent } from "./eventLog";
import { rawOf } from "./protectedOperation";
import { discardNote, safetyNote } from "./questionTexts";
import { count } from "./texts";
import type { WorkspaceContext } from "./workspaceContext";

type Callbacks = { onExported: () => void; onRestored: () => void };

/** Exportar, importar e restaurar o backup, e recomeçar quando a base não pode ser lida. */
export function backupFileActions(context: WorkspaceContext, { onExported, onRestored }: Callbacks) {
  const { storage, load, today, view, ask, show, accept, acceptUndoable, protect, selectNow } = context;

  function confirmRestore(restored: Workspace, fileName: string) {
    const current = loadWorkspace(storage);
    if (current.status === "unavailable") {
      show(current.reason, "error");
      return;
    }
    const differences = current.status === "ready" ? workspaceDifferences(current.base, restored) : null;
    const content = `${count(restored.clients.length, "cliente", "clientes")}, ${count(restored.records.length, "lançamento mensal", "lançamentos mensais")} e ${count(restored.dailyRecords.length, "diário", "diários")}`;
    const raw = rawOf(current);
    ask({
      title: "Restaurar backup?",
      description: [
        `O arquivo ${fileName} tem ${content}, e substitui a base atual.`,
        differences && describeDifferences(differences),
        differences && differences.onlyOpen > 0 && restoreLoss(differences.onlyOpen),
        safetyNote() + discardNote(view().dirty),
      ]
        .filter(Boolean)
        .join(" "),
      label: "Restaurar backup",
      danger: true,
      focusAfter: "cliente-ativo",
      action: () =>
        void protect(
          "importar",
          before => {
            const result = commitWorkspace(storage, restored, "importar", raw, true);
            const next =
              current.status === "ready"
                ? acceptUndoable(result, "Backup restaurado.", before)
                : accept(result, "Backup restaurado.");
            if (!next) return;
            void logEvent("importacao", { clientes: next.clients.length, lancamentos: next.records.length });
            selectNow(next, next.clients[0]?.id ?? null, GENERAL, { year: today.year, month: today.month });
            onRestored();
          },
          raw,
        ),
    });
  }

  async function importBackup(file: File) {
    if (file.size > MAX_BACKUP_BYTES) {
      show("O backup ultrapassa o limite de 5 MB.", "error");
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseWorkspace(text);
      if (parsed.ok) confirmRestore(parsed.base, file.name);
      else show(importRefusal(text, parsed.reason), "error");
    } catch {
      show("Não foi possível ler esse arquivo. Nenhum dado foi alterado.", "error");
    }
  }

  function exportBackup() {
    const latest = loadWorkspace(storage);
    if (latest.status !== "ready") {
      show("Não foi possível exportar a base. Baixe a cópia bruta do aviso, se disponível.", "error");
      return;
    }
    try {
      downloadText(backupFileName(new Date()), exportWorkspace(latest.base));
    } catch {
      show("Não foi possível gerar o arquivo de backup. Nenhum dado foi alterado.", "error");
      return;
    }
    onExported();
    show("Backup exportado com clientes, marketplaces, mensais, diários e limites.", "success");
  }

  function resetUnreadable() {
    const raw = load.status === "invalid" ? load.raw : null;
    ask({
      title: "Apagar os dados ilegíveis?",
      description:
        "Uma cópia bruta será guardada antes de criar a base vazia. Esta ação não pode ser desfeita sem um backup.",
      label: "Apagar e começar do zero",
      danger: true,
      action: () =>
        void protect("zerar", () => {
          const next = accept(commitWorkspace(storage, emptyWorkspace(), "zerar", raw, true), "Base vazia criada.");
          if (!next) return;
          void logEvent("base-zerada");
          selectNow(next, null, GENERAL, { year: today.year, month: today.month });
        }),
    });
  }

  return { confirmRestore, importBackup, exportBackup, resetUnreadable };
}
