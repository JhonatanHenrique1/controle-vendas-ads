import type { PriceSample } from "../domain/profit";

/** Preços salvos no Precificador, só para leitura. A conta é a do próprio Precificador. */
export type PricingClient = { readonly id: string; readonly name: string; readonly samples: readonly PriceSample[] };

type Draft = Record<string, unknown>;
type Engine = {
  calculate(draft: Draft, mode: "live" | "marketplace"): { valid: boolean; profit: number | null; base: number | null };
};
declare global {
  interface Window {
    Pricing?: Engine;
  }
}

export const PRICING_KEY = "precificador-rapido.v1";
const LINK_KEY = "controle.lucro.clientes";
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Anúncios ficam de fora: a estimativa desconta o gasto real do mês. */
export function readSamples(raw: string | null, engine: Engine): PricingClient[] {
  let store: unknown;
  try {
    store = JSON.parse(raw ?? "null");
  } catch {
    return [];
  }
  if (!object(store) || !Array.isArray(store.clients)) return [];
  return store.clients.filter(object).map(client => ({
    id: String(client.id),
    name: String(client.name),
    samples: (["live", "marketplace"] as const).flatMap(mode => {
      const items: unknown[] = Array.isArray(client[mode]) ? client[mode] : [];
      return items.flatMap(item => {
        if (!object(item) || !object(item.draft)) return [];
        const result = engine.calculate({ ...item.draft, ads: "", adsPercent: "" }, mode);
        if (!result.valid || result.profit === null || !result.base) return [];
        return [{ channel: String(item.draft.channel ?? ""), profitCents: result.profit, baseCents: result.base }];
      });
    }),
  }));
}

let engine: Promise<Engine> | null = null;
function loadEngine(): Promise<Engine> {
  engine ??= new Promise<Engine>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "precificador/js/domain.js";
    script.onload = () => (window.Pricing ? resolve(window.Pricing) : reject(Error("Precificador indisponível")));
    script.onerror = () => reject(Error("Precificador indisponível"));
    document.head.append(script);
  }).catch(error => {
    engine = null;
    throw error;
  });
  return engine;
}

export async function loadPricingClients(): Promise<PricingClient[]> {
  return readSamples(localStorage.getItem(PRICING_KEY), await loadEngine());
}

/** Cliente do Controle → cliente do Precificador, quando os nomes são diferentes. */
export function readLinks(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(LINK_KEY) ?? "{}");
    return object(value) ? Object.fromEntries(Object.entries(value).map(([key, id]) => [key, String(id)])) : {};
  } catch {
    return {};
  }
}
