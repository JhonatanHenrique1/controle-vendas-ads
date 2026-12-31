import type { Draft } from "../domain/monthDraft";
import { downloadText } from "../ui/download";

/** O que estava digitado quando o cliente ou marketplace saiu da base: dá para baixar antes de dispensar. */
export function RecoveredDraftNote({ draft, onDismiss }: { draft: Draft; onDismiss: () => void }) {
  return (
    <div className="migration-note">
      <p>Um rascunho foi preservado porque o cliente ou marketplace dele não está mais na base.</p>
      <button
        type="button"
        className="btn-secondary btn-compact"
        onClick={() => downloadText("rascunho-recuperado.json", JSON.stringify(draft, null, 2))}
      >
        Baixar rascunho
      </button>
      <button type="button" className="btn-secondary btn-compact" onClick={onDismiss}>
        Dispensar rascunho
      </button>
    </div>
  );
}
