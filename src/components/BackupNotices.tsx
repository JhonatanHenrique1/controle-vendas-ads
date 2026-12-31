import type { Workspace } from "../domain/marketplace";
import { describeDifferences, workspaceDifferences } from "../storage/differences";
import { count } from "../ui/texts";
import type { BackupReview, NativeBackupState } from "../ui/useNativeBackup";

const copyDate = (at: Date) =>
  `${at.toLocaleDateString("pt-BR")} às ${at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;

type Props = {
  state: NativeBackupState;
  /** Base aberta, ou `null` quando ela não pôde ser lida. */
  base: Workspace | null;
  canRestore: boolean;
  onRestore: (copy: Workspace, fileName: string) => void;
  onKeep: (review: BackupReview) => void;
  onRetry: () => void;
};

/** Situações do backup automático que pedem uma escolha. Aparecem em todas as telas. */
export function BackupNotices({ state, base, canRestore, onRestore, onKeep, onRetry }: Props) {
  if (state.status === "failed" || state.status === "paused") {
    return (
      <section className="migration-note" aria-label="Situação do backup automático">
        <div className="migration-note__text">
          <p>{state.reason}</p>
          {state.detail && (
            <details>
              <summary>Detalhe técnico</summary>
              <p>{state.detail}</p>
            </details>
          )}
        </div>
        <button type="button" className="btn-secondary btn-compact" onClick={onRetry}>
          Tentar backup novamente
        </button>
      </section>
    );
  }
  if (state.status !== "review") return null;
  const { copy } = state;
  return (
    <section className="migration-note" aria-label="Conferência do backup automático">
      <div className="migration-note__text">
        {copy.status === "different" ? (
          <DifferentCopy copy={copy} base={base} />
        ) : (
          <p>
            A cópia automática <strong>{copy.fileName}</strong> está ilegível. Ela será guardada separadamente se você
            escolher usar a base atual.
          </p>
        )}
      </div>
      {copy.status === "different" && canRestore && (
        <button
          type="button"
          className="btn-secondary btn-compact"
          onClick={() => onRestore(copy.backup, copy.fileName)}
        >
          Restaurar cópia automática
        </button>
      )}
      {base && (
        <button type="button" className="btn-secondary btn-compact" onClick={() => onKeep(copy)}>
          Manter base atual
        </button>
      )}
    </section>
  );
}

function DifferentCopy({
  copy,
  base,
}: {
  copy: Extract<BackupReview, { status: "different" }>;
  base: Workspace | null;
}) {
  const date = <strong>{copyDate(copy.modifiedAt)}</strong>;
  if (!base) {
    return (
      <p>
        A base salva não pôde ser lida. A cópia automática de {date} tem{" "}
        {count(copy.backup.clients.length, "cliente", "clientes")} e{" "}
        {count(copy.backup.records.length, "lançamento mensal", "lançamentos mensais")}.
      </p>
    );
  }
  const differences = workspaceDifferences(base, copy.backup);
  return (
    <>
      <p>
        A cópia automática de {date} é diferente da base aberta. {describeDifferences(differences)}
      </p>
      <p>Restaurar troca a base aberta por essa cópia. Manter guarda a cópia em separado e segue com a base aberta.</p>
      {differences.onlyOpen > 0 && (
        <p>
          <strong>{restoreLoss(differences.onlyOpen)}</strong>
        </p>
      )}
    </>
  );
}

/** O que uma restauração apaga: precisa aparecer antes da escolha e também na confirmação. */
export const restoreLoss = (onlyOpen: number): string =>
  `Restaurar tira da base ${count(onlyOpen, "lançamento que só existe", "lançamentos que só existem")} nela.`;
