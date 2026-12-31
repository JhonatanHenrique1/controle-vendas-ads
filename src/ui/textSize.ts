import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";

/** Amplia a janela inteira, com as duas áreas, como o zoom do navegador. */
export const TEXT_SIZES = [
  { id: "normal", label: "Normal", zoom: 1 },
  { id: "grande", label: "Grande", zoom: 1.1 },
  { id: "maior", label: "Maior", zoom: 1.25 },
] as const;
export type TextSize = (typeof TEXT_SIZES)[number]["id"];

const KEY = "controle.tamanho-do-texto";
const find = (id: string | null) => TEXT_SIZES.find(size => size.id === id) ?? TEXT_SIZES[0];

export function readTextSize(storage: Pick<Storage, "getItem">): TextSize {
  try {
    return find(storage.getItem(KEY)).id;
  } catch {
    return "normal";
  }
}

export function saveTextSize(storage: Pick<Storage, "setItem">, size: TextSize): void {
  try {
    storage.setItem(KEY, size);
  } catch {
    /* vale só até fechar */
  }
}

/** Só existe no programa instalado; no navegador o zoom é o do próprio navegador. */
export async function applyTextSize(size: TextSize): Promise<void> {
  if (isTauri()) await getCurrentWebview().setZoom(find(size).zoom);
}
