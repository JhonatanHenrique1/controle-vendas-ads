import { useRef } from "react";
import type { PricingBackup } from "../ui/areas";
import type { BackupNote } from "../ui/backupNote";
import { storagePlace } from "../ui/texts";
import { Menu } from "./Menu";

/** O comando "Importar backup" da paleta aperta este mesmo campo. */
export const BACKUP_FILE_INPUT = "arquivo-de-backup";

type Props = {
  note: BackupNote | null;
  pricing: PricingBackup | undefined;
  canExport: boolean;
  canImport: boolean;
  onExport: () => void;
  onImport: (file: File) => void;
  /** Abre a aba Backup do Precificador, que guarda os preços num arquivo próprio. */
  onPricing: () => void;
};

/**
 * Backup do sistema inteiro, no mesmo lugar em todas as abas. O selo fica em amarelo quando algo pede
 * atenção: cópia pausada ou com falha, ou último backup há mais de 7 dias.
 */
export function BackupMenu({ note, pricing, canExport, canImport, onExport, onImport, onPricing }: Props) {
  const file = useRef<HTMLInputElement>(null);
  const pricingFailed = pricing === "failed" || pricing === "protected-failed";
  const attention = pricingFailed || Boolean(note?.problem);
  const text = pricingFailed ? "Backup do Precificador falhou" : (note?.text ?? "Backup");
  const detail = pricingFailed ? "Abra o Precificador e confira a aba Backup." : note?.title;
  return (
    <>
      <Menu
        id="menu-backup"
        label={text === "Backup" ? "Backup" : `Backup: ${text}`}
        className={attention ? "system-backup system-backup--attention" : "system-backup"}
        text={
          <>
            <span className="system-backup__dot" aria-hidden="true" />
            <span className="system-backup__text">{text}</span>
          </>
        }
      >
        <p className="menu__note">
          Dados salvos {storagePlace()}. {detail}
        </p>
        <button type="button" disabled={!canExport} onClick={onExport}>
          Exportar backup
        </button>
        <button type="button" disabled={!canImport} onClick={() => file.current?.click()}>
          Importar backup
        </button>
        <button type="button" onClick={onPricing}>
          Backup do Precificador
        </button>
      </Menu>
      <span className="sr-only" role="status">
        {attention ? text : ""}
      </span>
      <input
        ref={file}
        id={BACKUP_FILE_INPUT}
        type="file"
        accept=".json,application/json"
        aria-label="Arquivo de backup"
        hidden
        tabIndex={-1}
        onChange={event => {
          const chosen = event.target.files?.[0];
          event.target.value = "";
          if (chosen) onImport(chosen);
        }}
      />
    </>
  );
}
