import { invoke, isTauri } from "@tauri-apps/api/core";

/**
 * Registro local de eventos do programa instalado (`eventos.log`, na pasta de dados do app).
 * Envie só contagens, estados e motivos de erro: nunca nomes de clientes nem valores.
 * Na versão navegador não faz nada; uma falha no registro nunca afeta a tela.
 */
export async function logEvent(event: string, fields: Record<string, string | number | boolean> = {}): Promise<void> {
  if (!isTauri()) return;
  const detail = Object.entries(fields)
    .map(([name, value]) => {
      const text = String(value);
      return `${name}=${/\s/.test(text) ? `"${text}"` : text}`;
    })
    .join(" ");
  try {
    await invoke("log_event", { event, detail });
  } catch {
    // O registro é só diagnóstico.
  }
}
