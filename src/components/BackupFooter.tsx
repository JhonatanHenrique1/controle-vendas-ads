import type { PricingBackup } from "../ui/areas";
import type { NativeBackupState } from "../ui/useNativeBackup";
import { buildBackupNote } from "../ui/backupNote";

export function backupTime(at: Date, now: Date) {
  const date = at.toDateString() === now.toDateString() ? "hoje" : at.toLocaleDateString("pt-BR");
  const time = at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `Backup local OK · ${date} ${time}`;
}

export function BackupFooter({
  state,
  pricing,
  retry,
  snapshotFailed,
}: {
  snapshotFailed?: boolean;
  state: NativeBackupState;
  pricing: PricingBackup | undefined;
  retry: () => void;
}) {
  if (state.status === "off") return null;
  const now = new Date();
  const note = buildBackupNote(state, false, null, now);
  const problem = pricing === "failed" || pricing === "protected-failed";
  return (
    <footer className="home-backup" role="status" aria-live="polite">
      <span className={note?.problem ? "backup-note--problem" : ""}>
        Vendas e Ads · {state.status === "saved" ? backupTime(state.at, now) : note?.text}
      </span>
      {(state.status === "failed" || state.status === "paused") && (
        <button type="button" onClick={retry}>
          Tentar novamente
        </button>
      )}
      {snapshotFailed && (
        <span className="backup-note--problem">
          Vendas e Ads · Falha na última cópia antes da operação. A alteração foi cancelada.
        </span>
      )}
      {pricing && (
        <span className={problem ? "backup-note--problem" : ""}>
          Precificador ·{" "}
          {pricing instanceof Date
            ? backupTime(pricing, now)
            : pricing === "protected-failed"
              ? "Falha ao gravar a cópia de segurança"
              : pricing === "failed"
                ? "Falha no backup local. Confira a aba Backup."
                : "Conferindo backup…"}
        </span>
      )}
    </footer>
  );
}
