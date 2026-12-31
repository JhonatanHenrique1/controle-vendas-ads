import { useState } from "react";
import type { StorageLike } from "../storage/base";

const LAST_EXPORT_KEY = "controle-vendas-ads-ultimo-backup";

function readLastExport(storage: StorageLike | null): string | null {
  try {
    return storage?.getItem(LAST_EXPORT_KEY) ?? null;
  } catch {
    return null;
  }
}

/** Data do último backup exportado neste navegador, para o lembrete do cabeçalho. */
export function useLastExport(storage: StorageLike | null) {
  const [lastExport, setLastExport] = useState(() => readLastExport(storage));
  function markExported() {
    const at = new Date().toISOString();
    try {
      storage?.setItem(LAST_EXPORT_KEY, at);
    } catch {
      /* só o lembrete deixa de ser atualizado */
    }
    setLastExport(at);
  }
  return { lastExport, markExported };
}
