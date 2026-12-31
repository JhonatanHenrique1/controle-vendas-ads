import type { DailyRecord } from "../domain/weekly";
import { limitKey, type Marketplace, type MarketRecord, type Workspace } from "../domain/marketplace";

/** "Hoje" dos testes de tela: segunda-feira, com o mês em andamento salvo até ontem. */
export const TODAY = { year: 2026, month: 12, day: 14 } as const;

const CLIENTS = [
  { id: "alfa", name: "Loja Alfa" },
  { id: "beta", name: "Loja Beta & Filhos" },
];
const CHANNELS = ["Shopee", "Mercado Livre", "TikTok Shop"];

const marketplaces: Marketplace[] = CLIENTS.flatMap(client => [
  { id: `legacy:${client.id}`, clientId: client.id, name: "Não separado", kind: "legacy" as const },
  ...CHANNELS.map((name, index) => ({
    id: `${client.id}-${index}`,
    clientId: client.id,
    name,
    kind: "marketplace" as const,
  })),
]);

/**
 * Vinte e quatro meses inventados, com altas e quedas. Dezembro de 2026 é parcial, a Loja Beta
 * não lançou o TikTok Shop em dezembro e tem um mês antigo ainda em "Não separado".
 */
function monthly(): MarketRecord[] {
  const rows: MarketRecord[] = [];
  for (const [c, client] of CLIENTS.entries())
    for (let i = 0; i < 24; i++) {
      const year = 2025 + Math.floor(i / 12),
        month = (i % 12) + 1;
      const current = year === TODAY.year && month === TODAY.month;
      for (let k = 0; k < CHANNELS.length; k++) {
        if (c === 1 && k === 2 && current) continue;
        const pairs = Math.round((180 + ((i * 37 + k * 53 + c * 91) % 140)) * (current ? 0.45 : 1));
        rows.push({
          clientId: client.id,
          marketplaceId: `${client.id}-${k}`,
          year,
          month,
          pairsSold: pairs,
          revenueCents: pairs * (6190 + k * 410 + (i % 5) * 35),
          adsSpendCents: pairs * (310 + ((i * 29 + k * 17) % 160)),
          ...(current ? { throughDay: TODAY.day - 1 } : {}),
        });
      }
    }
  rows.push({
    clientId: "beta",
    marketplaceId: "legacy:beta",
    year: 2024,
    month: 12,
    pairsSold: 400,
    revenueCents: 2_600_000,
    adsSpendCents: 150_000,
  });
  return rows.sort((a, b) => b.year - a.year || b.month - a.month);
}

function daily(): DailyRecord[] {
  return ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-14"].flatMap((date, i) =>
    [0, 1].map(k => ({
      clientId: "alfa",
      marketplaceId: `alfa-${k}`,
      date,
      pairsSold: 12 + i * 3 + k,
      revenueCents: (12 + i * 3 + k) * 6400,
      adsSpendCents: 4200 + i * 700,
    })),
  );
}

export function sampleBase(): Workspace {
  return {
    schemaVersion: 4,
    clients: CLIENTS.map(client => ({ ...client })),
    marketplaces: marketplaces.map(market => ({ ...market })),
    records: monthly(),
    limits: { [limitKey("alfa", TODAY)]: 500, [limitKey("alfa", TODAY, "alfa-1")]: 420 },
    dailyRecords: daily(),
  };
}
