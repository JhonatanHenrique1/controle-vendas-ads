import type { Client } from "../domain/client";
import { clientCatalog, pricingIdFor } from "../domain/clientIdentity";
import type { Workspace } from "../domain/marketplace";
import { PRICING_KEY } from "../ui/pricingSamples";
import { commitWorkspace, loadWorkspace } from "./workspace";
import { bad, type WorkspaceResult } from "./workspaceFormat";
import type { StorageLike } from "./base";

const presetsKey = "precificador-rapido.presets.v1";
const draftKeys = [
  "precificador-rapido.planilha-live.v1",
  "precificador-rapido.rascunhos.v1",
  "precificador-rapido.simulacoes.v1",
];
type PricingStore = {
  version: number;
  clients: (Client & { live: unknown[]; marketplace: unknown[] })[];
  activeClientId: string;
};

export function readPricingStore(raw: string): PricingStore {
  const base = JSON.parse(raw) as PricingStore | null;
  if (
    !base ||
    base.version !== 1 ||
    !Array.isArray(base.clients) ||
    !base.clients.length ||
    !base.clients.every(
      c =>
        c &&
        typeof c.id === "string" &&
        c.id &&
        typeof c.name === "string" &&
        Array.isArray(c.live) &&
        Array.isArray(c.marketplace),
    ) ||
    new Set(base.clients.map(c => c.id)).size !== base.clients.length ||
    !base.clients.some(c => c.id === base.activeClientId)
  ) {
    throw Error("O histórico do Precificador está indisponível para vincular. Confira a opção Backup e dados.");
  }
  return base;
}

type Copies = { sales(raw: string): Promise<unknown>; pricing(raw: string): Promise<unknown> };

/** O vínculo é publicado em uma única base. IDs históricos e armazenamento de preços ficam intactos. */
export async function saveCatalogLinks(
  storage: StorageLike,
  links: Record<string, string>,
  copies?: Copies,
  add?: (base: Workspace) => Workspace,
  expected?: Workspace,
): Promise<WorkspaceResult> {
  try {
    const current = loadWorkspace(storage);
    if (current.status !== "ready" && current.status !== "absent") return bad(current.reason);
    const raw = current.status === "ready" ? current.raw : null;
    if (expected && JSON.stringify(expected) !== JSON.stringify(current.base))
      return bad("O cadastro mudou. Abra a revisão novamente.");
    const before = storage.getItem(PRICING_KEY);
    const saved = before === null ? null : readPricingStore(before);
    const existing = new Set(saved?.clients.map(c => c.id));
    const base = add ? add(current.base) : current.base;
    const canonicalIds = new Map(base.clients.map(client => [pricingIdFor(client.id), client.id]));
    const owners = new Set(base.clients.map(client => client.id));
    const used = new Set<string>();
    for (const [id, target] of Object.entries(links)) {
      const was =
        current.base.pricingLinks && Object.hasOwn(current.base.pricingLinks, id)
          ? current.base.pricingLinks[id]
          : undefined;
      if (
        !owners.has(id) ||
        !target ||
        used.has(target) ||
        (canonicalIds.has(target) && canonicalIds.get(target) !== id) ||
        (!existing.has(target) && was !== target)
      )
        return bad("O vínculo está duplicado ou o cliente do Precificador mudou. Confira a seleção.");
      used.add(target);
    }
    if (
      !add &&
      current.status === "ready" &&
      current.base.pricingLinks &&
      JSON.stringify(current.base.pricingLinks) === JSON.stringify(links)
    )
      return { ok: true, base: current.base, sourceVersion: current.sourceVersion };
    const readParts = () => [storage.getItem(presetsKey), ...draftKeys.map(key => storage.getItem(key))];
    const parts = readParts();
    if (
      parts[1] &&
      JSON.parse(parts[1]).clients?.some(
        (entry: unknown) => Array.isArray(entry) && Array.isArray(entry[1]) && entry[1].length,
      )
    ) {
      return bad("Salve as alterações pendentes do Precificador antes de revisar os vínculos.");
    }
    if (copies) {
      if (raw !== null) await copies.sales(raw);
      if (saved) {
        const presets = parts[0] ? (JSON.parse(parts[0]).presets ?? {}) : {};
        await copies.pricing(
          JSON.stringify({
            formato: "precificador-rapido-backup",
            versao: 1,
            exportadoEm: new Date().toISOString(),
            dados: saved,
            presets,
            rascunhosLocais: Object.fromEntries(draftKeys.map((key, i) => [key, parts[i + 1] ?? null])),
          }),
        );
      }
    }
    if (storage.getItem(PRICING_KEY) !== before || readParts().some((part, i) => part !== parts[i]))
      return bad("Os preços ou rascunhos mudaram durante a cópia. Confira a seleção novamente.");
    return commitWorkspace(storage, { ...base, pricingLinks: links }, "cadastro-unificado", raw);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Falha ao preservar o cadastro anterior. Nada foi vinculado.");
  }
}

export { clientCatalog };
