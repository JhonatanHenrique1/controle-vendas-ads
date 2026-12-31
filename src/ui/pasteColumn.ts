import type { ClipboardEvent } from "react";

/**
 * Células de uma coluna coladas num campo só. O navegador troca a quebra de linha por um espaço, e
 * "150" sobre "200" seria lido como 150.200. Com tabulação, o campo avisa que há mais de um número.
 * Devolve o texto novo do campo, ou null quando a colagem normal já serve.
 */
export function pastedColumn(value: string, start: number, end: number, pasted: string): string | null {
  const text = value.slice(0, start) + pasted + value.slice(end);
  return /\d\s*[\r\n]\s*\d/.test(text) ? text.trim().replace(/\s*[\r\n]\s*/g, "\t") : null;
}

/** onPaste dos campos de número: `change` é a mesma função chamada ao digitar. */
export const pasteColumn = (change: (text: string) => void) => (event: ClipboardEvent<HTMLInputElement>) => {
  const { value, selectionStart, selectionEnd } = event.currentTarget;
  const text = pastedColumn(
    value,
    selectionStart ?? value.length,
    selectionEnd ?? value.length,
    event.clipboardData.getData("text"),
  );
  if (text === null) return;
  event.preventDefault();
  change(text);
};
