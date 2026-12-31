/** Tema do sistema inteiro, escolhido na barra do topo. O Precificador segue a mesma escolha. */
export type Theme = "dark" | "light";

const KEY = "controle.tema";

/** Escuro é o padrão: é como o sistema sempre abriu. */
export function readTheme(storage: Pick<Storage, "getItem">): Theme {
  try {
    return storage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function saveTheme(storage: Pick<Storage, "setItem">, theme: Theme): void {
  try {
    storage.setItem(KEY, theme);
  } catch {
    /* vale só até fechar */
  }
}

export const otherTheme = (theme: Theme): Theme => (theme === "dark" ? "light" : "dark");
export const themeLabel = (theme: Theme): string => (theme === "dark" ? "Tema escuro" : "Tema claro");
