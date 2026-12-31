import { expect, it, vi } from "vitest";
import { clientCatalog, reviewClientLinks } from "../domain/clientIdentity";
import type { Workspace } from "../domain/marketplace";
import { PRICING_KEY } from "../ui/pricingSamples";
import { STORAGE_KEY } from "./base";
import { saveCatalogLinks } from "./clientMigration";
import { loadWorkspace, removeWorkspaceEntity, renameWorkspaceEntity } from "./workspace";
import { exportWorkspace, newMarketplaces, parseWorkspace } from "./workspaceFormat";

const client = (id: string, name: string) => ({ id, name });
const sales = [client("a", "Loja Grande"), client("b", "Açúcar"), client("c", "Mesmo"), client("d", "Sem preços")];
const pricing = [
  client("p", "Abreviação"),
  client("q", "acucar"),
  client("r", "Mesmo"),
  client("s", "MESMO"),
  client("t", "Só precificação"),
];
const priceRaw = JSON.stringify({
  version: 1,
  activeClientId: "p",
  clients: pricing.map(c => ({
    ...c,
    live: [{ id: "preço-" + c.id, draft: { name: "Modelo fictício", price: "100" } }],
    marketplace: [],
  })),
});
const base: Workspace = {
  schemaVersion: 6,
  clients: sales,
  dailyRecords: [],
  limits: {},
  marketplaces: sales.flatMap(c => newMarketplaces(c.id)),
  records: [
    {
      clientId: "a",
      marketplaceId: "shopee:a",
      year: 2026,
      month: 12,
      pairsSold: 4,
      revenueCents: 32000,
      adsSpendCents: 1000,
    },
  ],
};
function memory() {
  const data = new Map([
    [STORAGE_KEY, JSON.stringify(base)],
    [PRICING_KEY, priceRaw],
  ]);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

it("recupera vínculos explícitos e nomes equivalentes únicos, preservando casos ambíguos", () => {
  const rows = reviewClientLinks(base, pricing, { a: "p" });
  expect(rows.map(r => [r.client.id, r.suggestion, r.conflict])).toEqual([
    ["a", "p", false],
    ["b", "q", false],
    ["c", undefined, true],
    ["d", undefined, false],
  ]);
  expect(
    reviewClientLinks(base, pricing, { a: "p", b: "p" })
      .slice(0, 2)
      .every(r => r.conflict),
  ).toBe(true);
  expect(reviewClientLinks({ ...base, pricingLinks: {} }, pricing, {}).every(r => !r.suggestion)).toBe(true);
});

it("guarda as duas versões antes de publicar e recupera vínculos ao exportar e renomear", async () => {
  const storage = memory();
  const calls: string[] = [];
  const result = await saveCatalogLinks(
    storage,
    { a: "p", b: "q" },
    {
      sales: async raw => {
        expect(raw).toEqual(storage.data.get(STORAGE_KEY));
        calls.push("vendas");
      },
      pricing: async raw => {
        expect(JSON.parse(raw).dados).toEqual(JSON.parse(priceRaw));
        calls.push("preços");
      },
    },
  );
  expect(calls).toEqual(["vendas", "preços"]);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.base.records).toEqual(base.records);
  expect(storage.data.get(PRICING_KEY)).toBe(priceRaw);
  expect(parseWorkspace(exportWorkspace(result.base))).toMatchObject({ base: { pricingLinks: { a: "p", b: "q" } } });
  const renamed = renameWorkspaceEntity(storage, "client", "a", "Outra loja");
  expect(renamed.ok && clientCatalog(renamed.base)[0]).toEqual({ id: "a", name: "Outra loja", pricingId: "p" });
  expect(renamed.ok && clientCatalog(renamed.base).at(-1)?.pricingId).toBe("cva:d");
  const removed = removeWorkspaceEntity(storage, "client", "a");
  expect(removed).toMatchObject({ ok: true, base: { pricingLinks: { b: "q" } } });
  expect(storage.data.get(PRICING_KEY)).toBe(priceRaw);
});

it("falha de cópia ou alteração concorrente preserva vínculos anteriores e permite repetir", async () => {
  const storage = memory(),
    before = storage.getItem(STORAGE_KEY);
  expect(
    await saveCatalogLinks(
      storage,
      { a: "p" },
      {
        sales: async () => {},
        pricing: async () => {
          throw Error("arquivo bloqueado");
        },
      },
    ),
  ).toMatchObject({ ok: false });
  expect(storage.getItem(STORAGE_KEY)).toBe(before);
  expect(
    await saveCatalogLinks(
      storage,
      { a: "p" },
      {
        sales: async () => {},
        pricing: async () => storage.setItem(PRICING_KEY, priceRaw + " "),
      },
    ),
  ).toMatchObject({ ok: false });
  expect(storage.getItem(STORAGE_KEY)).toBe(before);
  const copy = vi.fn(async () => {});
  expect(await saveCatalogLinks(storage, { a: "p" }, { sales: copy, pricing: copy })).toMatchObject({ ok: true });
  expect(await saveCatalogLinks(storage, { a: "p" }, { sales: copy, pricing: copy })).toMatchObject({ ok: true });
  expect(copy).toHaveBeenCalledTimes(2);
  expect(await saveCatalogLinks(storage, { a: "p", b: "p" })).toMatchObject({ ok: false });
  expect(loadWorkspace(storage)).toMatchObject({ base: { pricingLinks: { a: "p" } } });
});
