import { GENERAL, type Workspace } from "../domain/marketplace";
import type { StorageLike } from "../storage/base";

/** Cliente e marketplace abertos por último. Fica fora da base: não entra em backup. */
const KEY = "controle-vendas-ads-ultima-visao";
export type LastView = { clientId: string | null; marketId: string };

export function readLastView(storage: StorageLike | null, base: Workspace): LastView {
  const first = { clientId: base.clients[0]?.id ?? null, marketId: GENERAL };
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? "null") as Partial<LastView> | null;
    const client = base.clients.find(c => c.id === saved?.clientId);
    if (!client) return first;
    const market = base.marketplaces.find(m => m.id === saved?.marketId && m.clientId === client.id);
    return { clientId: client.id, marketId: market?.id ?? GENERAL };
  } catch {
    return first;
  }
}

export function saveLastView(storage: StorageLike | null, view: LastView): void {
  try {
    storage?.setItem(KEY, JSON.stringify(view));
  } catch {
    /* só deixa de lembrar onde estava */
  }
}
