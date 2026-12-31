import type { Client } from "./client";
import type { Workspace } from "./marketplace";

export const pricingIdFor = (id: string) => `cva:${id}`;
const ownLink = (links: Workspace["pricingLinks"], clientId: string) =>
  links && Object.hasOwn(links, clientId) ? links[clientId] : undefined;

export function clientCatalog(base: Workspace) {
  return base.clients.map(client => ({
    ...client,
    pricingId: ownLink(base.pricingLinks, client.id) ?? pricingIdFor(client.id),
  }));
}

const nameKey = (name: string) =>
  name.normalize("NFD").replace(/\p{M}/gu, "").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");

export function reviewClientLinks(base: Workspace, pricing: readonly Client[], legacy: Record<string, string>) {
  const installed = clientCatalog(base);
  const reserved = new Map(installed.map(c => [c.pricingId, c.id]));
  const legacyCounts = new Map<string, number>();
  for (const client of base.clients) {
    const id = Object.hasOwn(legacy, client.id) ? legacy[client.id] : undefined;
    if (id) legacyCounts.set(id, (legacyCounts.get(id) ?? 0) + 1);
  }
  const used = new Set(installed.map(c => c.pricingId));
  const suggested = new Map<string, string>();
  for (const client of installed) {
    const old = Object.hasOwn(legacy, client.id) ? legacy[client.id] : undefined;
    if (
      base.pricingLinks === undefined &&
      old &&
      legacyCounts.get(old) === 1 &&
      !used.has(old) &&
      pricing.some(p => p.id === old)
    ) {
      used.add(old);
      suggested.set(client.id, old);
    }
  }
  return installed.map(client => {
    const old = Object.hasOwn(legacy, client.id) ? legacy[client.id] : undefined;
    const linked = ownLink(base.pricingLinks, client.id);
    const available = pricing.filter(p => !reserved.has(p.id) || reserved.get(p.id) === client.id);
    const matches = available.filter(p => nameKey(p.name) === nameKey(client.name) && !used.has(p.id));
    const uniqueName = installed.filter(c => nameKey(c.name) === nameKey(client.name)).length === 1;
    const suggestion =
      suggested.get(client.id) ??
      (!linked && !old && base.pricingLinks === undefined && uniqueName && matches.length === 1
        ? matches[0]?.id
        : undefined);
    return {
      client,
      linked,
      suggestion,
      available,
      conflict: Boolean(!linked && !suggestion && (old || matches.length > 1 || (!uniqueName && matches.length))),
    };
  });
}
