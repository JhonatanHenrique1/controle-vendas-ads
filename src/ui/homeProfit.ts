import { pricingIdFor } from "../domain/clientIdentity";
import { GENERAL, scopedRecords, type Workspace } from "../domain/marketplace";
import type { Period } from "../domain/period";
import { estimateProfit, type ProfitEstimate } from "../domain/profit";
import { findRecord } from "../domain/record";
import type { PricingClient } from "./pricingSamples";

/** Os preços do Precificador ligados ao cliente e a estimativa do mês com eles. */
export function clientEstimate(
  base: Workspace,
  clientId: string,
  period: Period,
  pricing: readonly PricingClient[] | null,
) {
  const linked =
    base.pricingLinks && Object.hasOwn(base.pricingLinks, clientId) ? base.pricingLinks[clientId] : undefined;
  const source = pricing?.find(item => item.id === (linked ?? pricingIdFor(clientId)));
  const estimate: ProfitEstimate | null = source ? estimateProfit(base, clientId, period, source.samples) : null;
  return { source, estimate };
}

export type HomeProfit = {
  /** Soma do lucro estimado dos clientes que têm preços para as vendas do mês. */
  readonly cents: bigint;
  /** O lucro de cada cliente que entrou na soma. */
  readonly parts: readonly { readonly name: string; readonly cents: bigint }[];
  readonly counted: number;
  /** Clientes com venda no mês e sem estimativa: o total não os inclui. */
  readonly missing: readonly string[];
};

export function homeProfit(
  base: Workspace,
  period: Period,
  pricing: readonly PricingClient[] | null,
): HomeProfit | null {
  if (!pricing || pricing.length === 0) return null;
  const parts: { name: string; cents: bigint }[] = [];
  const missing: string[] = [];
  for (const client of base.clients) {
    const { estimate } = clientEstimate(base, client.id, period, pricing);
    if (estimate) parts.push({ name: client.name, cents: estimate.cents });
    else if (findRecord(scopedRecords(base, client.id, GENERAL), period)) missing.push(client.name);
  }
  return parts.length === 0
    ? null
    : { cents: parts.reduce((sum, part) => sum + part.cents, 0n), parts, counted: parts.length, missing };
}
