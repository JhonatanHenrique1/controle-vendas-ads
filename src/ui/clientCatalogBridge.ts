import { invoke, isTauri } from "@tauri-apps/api/core";
import { clientCatalog, pricingIdFor, reviewClientLinks } from "../domain/clientIdentity";
import type { Workspace } from "../domain/marketplace";
import { readPricingStore, saveCatalogLinks } from "../storage/clientMigration";
import { saveSnapshotBefore } from "../storage/nativeWorkspace";
import { createWorkspaceClient, loadWorkspace, renameWorkspaceEntity } from "../storage/workspace";
import { newMarketplaces, validText, WORKSPACE_VERSION } from "../storage/workspaceFormat";
import type { WorkspaceResult } from "../storage/workspaceFormat";
import { PRICING_KEY, readLinks } from "./pricingSamples";

export const CATALOG_CHANGED = "controle-cadastro-alterado";

function publish(result: WorkspaceResult) {
  if (!result.ok) throw Error(result.reason);
  window.dispatchEvent(new CustomEvent<WorkspaceResult>(CATALOG_CHANGED, { detail: result }));
  return result.base;
}

function copies() {
  if (!isTauri()) return undefined;
  return {
    sales: (raw: string) => saveSnapshotBefore(raw, "cadastro-unificado"),
    pricing: (content: string) =>
      invoke<string>("save_pricing_file", {
        name: `precificador-seguranca-cadastro-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
        content,
      }),
  };
}

export async function applyClientLinks(links: Record<string, string>, expected: Workspace) {
  return publish(await saveCatalogLinks(localStorage, links, copies(), undefined, expected));
}

export async function migrateClientLinks(base: Workspace) {
  if (base.pricingLinks !== undefined) return;
  const current = loadWorkspace(localStorage);
  if (current.status !== "ready" || current.sourceVersion !== WORKSPACE_VERSION) return;
  const raw = localStorage.getItem(PRICING_KEY);
  if (!raw) return;
  const review = reviewClientLinks(base, readPricingStore(raw).clients, readLinks());
  const entries = review.flatMap(row => (row.suggestion ? [[row.client.id, row.suggestion]] : []));
  if (entries.length) await applyClientLinks(Object.fromEntries(entries), base);
}

export const catalogBridge = {
  catalog: () => {
    const load = loadWorkspace(localStorage);
    return load.status === "ready" || load.status === "absent" ? clientCatalog(load.base) : null;
  },
  createClient: (name: string) => {
    const before = catalogBridge.catalog();
    if (before === null) throw Error("O cadastro de Vendas e Ads está indisponível.");
    const known = new Set(before.map(c => c.id));
    const base = publish(createWorkspaceClient(localStorage, name));
    const client = base.clients.find(c => !known.has(c.id));
    if (!client) throw Error("Não foi possível identificar o cliente cadastrado.");
    return pricingIdFor(client.id);
  },
  renameClient: (id: string, name: string) => publish(renameWorkspaceEntity(localStorage, "client", id, name)),
  adoptClient: async (pricingId: string, name: string) => {
    const load = loadWorkspace(localStorage);
    if (load.status !== "ready" && load.status !== "absent") throw Error(load.reason);
    const raw = localStorage.getItem(PRICING_KEY);
    if (!raw || !readPricingStore(raw).clients.some(c => c.id === pricingId))
      throw Error("Salve primeiro o cadastro no Precificador.");
    if (clientCatalog(load.base).some(c => c.pricingId === pricingId))
      throw Error("O cliente já está no cadastro unificado.");
    if (!validText(name, 80)) throw Error("Informe um nome de 1 a 80 caracteres.");
    if (load.base.clients.some(c => c.name.toLocaleLowerCase("pt-BR") === name.trim().toLocaleLowerCase("pt-BR")))
      throw Error("Já existe um cliente com esse nome. Use a revisão de vínculos no Início.");
    const id = crypto.randomUUID();
    const links = { ...load.base.pricingLinks, [id]: pricingId };
    return publish(
      await saveCatalogLinks(
        localStorage,
        links,
        copies(),
        base => ({
          ...base,
          clients: [...base.clients, { id, name: name.trim() }],
          marketplaces: [...base.marketplaces, ...newMarketplaces(id)],
        }),
        load.base,
      ),
    );
  },
};
