/** Copia exatamente o texto; sem a permissão do navegador, usa a seleção do próprio campo. */
export async function copyText(text: string, field: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!field?.value.startsWith(text)) return false;
    field.focus();
    field.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  }
}
