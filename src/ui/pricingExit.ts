import type { PricingApi, PricingPending } from "./pricingHost";

export function exitDescription(pending: PricingPending): string {
  const count = pending.count === 1 ? "1 alteração pendente" : `${pending.count} alterações pendentes`;
  const clients = pending.clients.map(client => `${client.name} (${client.count})`).join(", ");
  const message = pending.canKeep
    ? "Manter os rascunhos deixa as alterações para depois, sem atualizar os preços salvos."
    : "Há alterações sem cópia local confirmada. Salve antes de sair.";
  return `${count} no Precificador. ${clients}. ${message}`;
}

export function resolveExit(api: PricingApi, action: "save" | "keep"): boolean {
  const pending = api.pending?.();
  if (!pending?.count) return !api.hasPending();
  if (action === "keep") return pending.canKeep;
  return api.saveAll?.() === true && !api.hasPending();
}
