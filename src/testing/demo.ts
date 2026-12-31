import type { Client, ClientRecord } from "../domain/client";

/** Fixtures apenas para os testes de métricas e isolamento. Não entram na aplicação entregue. */
export const DEMO_CLIENTS: readonly Client[] = [
  { id: "demo-client-a", name: "Cliente Exemplo A" },
  { id: "demo-client-b", name: "Cliente Exemplo B" },
];

export const DEMO_RECORDS: readonly ClientRecord[] = [
  {
    clientId: "demo-client-a",
    year: 2026,
    month: 10,
    pairsSold: 1250,
    revenueCents: 8_125_000,
    adsSpendCents: 1_062_500,
  },
  {
    clientId: "demo-client-a",
    year: 2026,
    month: 9,
    pairsSold: 1200,
    revenueCents: 7_800_000,
    adsSpendCents: 960_000,
  },
  {
    clientId: "demo-client-a",
    year: 2026,
    month: 8,
    pairsSold: 1000,
    revenueCents: 6_500_000,
    adsSpendCents: 1_000_000,
  },
  {
    clientId: "demo-client-b",
    year: 2026,
    month: 10,
    pairsSold: 840,
    revenueCents: 6_720_000,
    adsSpendCents: 504_000,
  },
  {
    clientId: "demo-client-b",
    year: 2026,
    month: 9,
    pairsSold: 900,
    revenueCents: 7_200_000,
    adsSpendCents: 630_000,
  },
  {
    clientId: "demo-client-b",
    year: 2026,
    month: 8,
    pairsSold: 750,
    revenueCents: 6_000_000,
    adsSpendCents: 600_000,
  },
];
