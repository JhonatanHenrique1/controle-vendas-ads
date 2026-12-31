import type { NativeBackupState } from "./useNativeBackup";
import { BACKUP_FOLDER } from "./texts";

/** Uma linha na barra do topo sobre a cópia dos dados. `problem` é o que pede atenção. */
export type BackupNote = { readonly text: string; readonly title?: string | undefined; readonly problem: boolean };

const WEEK_MS = 7 * 86_400_000;
const isOld = (at: Date, now: Date) => now.getTime() - at.getTime() >= WEEK_MS;
const day = (at: Date) => at.toLocaleDateString("pt-BR");
const exported = (at: Date, now: Date): BackupNote => ({
  text: `Último backup exportado em ${day(at)}`,
  title: isOld(at, now) ? "Faz uma semana ou mais: exporte um backup novo." : undefined,
  problem: isOld(at, now),
});

export function buildBackupNote(
  state: NativeBackupState,
  hasRecords: boolean,
  lastExport: string | null,
  now: Date,
): BackupNote | null {
  const exportedAt = lastExport ? new Date(lastExport) : null;
  switch (state.status) {
    case "checking":
      return { text: "Conferindo o backup automático…", problem: false };
    case "ready":
      return {
        text: "Backup automático ativo",
        title: `Cada alteração salva grava a cópia do dia em ${BACKUP_FOLDER}.`,
        problem: false,
      };
    case "saved": {
      const title = `Cada alteração salva grava a cópia do dia em ${BACKUP_FOLDER}.`;
      if (state.at.toDateString() === now.toDateString())
        return {
          text: `Backup automático salvo às ${state.at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`,
          title,
          problem: false,
        };
      // Vale a cópia mais nova: exportar um backup também tira o alerta.
      if (exportedAt && exportedAt > state.at) return exported(exportedAt, now);
      if (isOld(state.at, now))
        return {
          text: `Último backup em ${day(state.at)}`,
          title: "O backup mais recente tem mais de 7 dias. Exporte um backup novo.",
          problem: true,
        };
      return { text: `Backup automático de ${day(state.at)}`, title, problem: false };
    }
    case "paused":
      return { text: "Backup automático pausado", title: state.reason, problem: true };
    case "failed":
      return { text: "Backup automático falhou", title: "Exporte um backup manualmente.", problem: true };
    case "review":
      return { text: "Backup automático aguardando escolha", problem: true };
  }
  // Versão navegador: não há cópia automática, só o lembrete de exportar.
  if (!hasRecords) return null;
  if (!exportedAt)
    return {
      text: "Nenhum backup exportado neste navegador",
      title: "Use Exportar backup para guardar uma cópia fora do navegador.",
      problem: true,
    };
  return exported(exportedAt, now);
}
