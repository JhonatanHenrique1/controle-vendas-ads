import type { CalendarDay, Period } from "../domain/period";
import type { Workspace } from "../domain/marketplace";
import type { StorageLike } from "../storage/base";
import type { WorkspaceLoad } from "../storage/workspace";
import type { WorkspaceResult } from "../storage/workspaceFormat";
import type { OpenView } from "./protectedOperation";
import type { Confirmation } from "./useConfirm";
import type { ToastKind } from "./useToast";

/** O que a tela principal empresta às ações que gravam na base. */
export type WorkspaceContext = {
  storage: StorageLike | null;
  base: Workspace;
  load: WorkspaceLoad;
  today: CalendarDay;
  /** O que está aberto agora, mesmo depois de uma espera. */
  view: () => OpenView;
  ask: (question: Confirmation) => void;
  show: (text: string, kind?: ToastKind) => void;
  accept: (result: WorkspaceResult, message: string) => Workspace | null;
  /** Igual a `accept`, com o botão Desfazer no aviso. */
  acceptUndoable: (result: WorkspaceResult, message: string, before: string | null) => Workspace | null;
  /** Guarda uma cópia em arquivo antes de remover ou substituir dados. */
  protect: (reason: string, action: (before: string | null) => void, expectedRaw?: string | null) => Promise<void>;
  /** Pergunta antes de descartar o que não foi salvo. */
  afterDiscard: (action: () => void) => void;
  selectNow: (base: Workspace, clientId: string | null, marketId: string, period: Period) => void;
};
