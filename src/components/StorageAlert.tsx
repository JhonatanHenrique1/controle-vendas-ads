import type { WorkspaceLoad } from "../storage/workspace";
import { storagePlace, unavailableHelp } from "../ui/texts";
import { AlertIcon } from "./Icons";

type Props = {
  load: WorkspaceLoad;
  onDownload: () => void;
  onReset: () => void;
  /** Falso quando a base veio de uma versão mais nova: apagar nunca é a saída certa. */
  allowReset?: boolean;
};

/** Problemas de leitura da base real e falhas de ações globais. Nada é apagado sem confirmação. */
export function StorageAlert({ load, onDownload, onReset, allowReset = true }: Props) {
  return (
    <>
      {load.status === "invalid" && (
        <section className="alert" role="alert" aria-labelledby="alerta-dados-titulo">
          <h2 id="alerta-dados-titulo" className="alert-title">
            <AlertIcon />
            Não foi possível ler os dados salvos {storagePlace()}
          </h2>
          <p className="alert-text">
            {load.reason} O conteúdo foi mantido intacto. Baixe uma cópia ou importe um backup para recuperar seus
            dados.
          </p>
          <div className="alert-actions">
            <button type="button" className="btn-secondary" onClick={onDownload}>
              Baixar cópia dos dados salvos
            </button>
            {allowReset && (
              <button type="button" className="btn-danger" onClick={onReset}>
                Apagar e começar do zero
              </button>
            )}
          </div>
        </section>
      )}
      {load.status === "unavailable" && (
        <section className="alert" role="alert" aria-labelledby="alerta-indisponivel-titulo">
          <h2 id="alerta-indisponivel-titulo" className="alert-title">
            <AlertIcon />
            Armazenamento indisponível
          </h2>
          <p className="alert-text">
            {load.reason} {unavailableHelp()}
          </p>
        </section>
      )}
    </>
  );
}
