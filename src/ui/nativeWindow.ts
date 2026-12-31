import { invoke, isTauri } from "@tauri-apps/api/core";

/**
 * Informa ao programa instalado se há alterações não salvas no formulário.
 * O fechamento da janela é decidido no lado nativo (Rust): sem alterações, fecha direto; com
 * alterações, um aviso do Windows pergunta antes. Se este aviso não chegar, o programa fecha
 * normalmente: a janela nunca fica presa. Na versão navegador não faz nada.
 */
const pendingByArea = new Map<string, boolean>();

/** Cada área do app (vendas, Precificador) informa a sua parte; vale o "não salvo" de qualquer uma. */
export async function reportUnsavedChanges(unsaved: boolean, area = "vendas"): Promise<void> {
  if (!isTauri()) return;
  pendingByArea.set(area, unsaved);
  try {
    await invoke("set_unsaved_changes", { unsaved: [...pendingByArea.values()].some(Boolean) });
  } catch {
    // Sem resposta do programa: o padrão nativo é fechar sem perguntar.
  }
}
