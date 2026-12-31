import { describe, expect, it } from "vitest";
import { GENERAL, scopedRecords } from "../domain/marketplace";
import { STORAGE_KEY } from "./base";
import { initializeWorkspace, moveLegacyRecords, SAFETY_KEY, saveMarketRecord } from "./workspace";
import { type WorkspaceResult } from "./workspaceFormat";

const v2 = JSON.stringify({
  schemaVersion: 2,
  clients: [{ id: "a", name: "A" }],
  records: [
    { clientId: "a", year: 2026, month: 10, pairsSold: 1250, revenueCents: 8_125_000, adsSpendCents: 1_062_500 },
    { clientId: "a", year: 2026, month: 11, pairsSold: 90, revenueCents: 585_000, adsSpendCents: 45_000 },
  ],
});
const mem = () => {
  const m = new Map([[STORAGE_KEY, v2]]);
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const ok = (r: WorkspaceResult) => {
  if (!r.ok) throw Error(r.reason);
  return r.base;
};

describe("mover meses de Não separado para um canal", () => {
  it("move todos os meses sem mudar nenhum total e guarda cópia antes", () => {
    const s = mem();
    const before = scopedRecords(ok(initializeWorkspace(s)), "a", GENERAL);
    const base = ok(moveLegacyRecords(s, "a", "shopee:a"));
    expect(base.records.map(r => r.marketplaceId)).toEqual(["shopee:a", "shopee:a"]);
    expect(scopedRecords(base, "a", GENERAL)).toEqual(before);
    expect(JSON.parse(s.m.get(SAFETY_KEY)!).at(-1).reason).toBe("mover-nao-separado");
  });
  it("recusa destino que já tem o mesmo mês e não altera nada", () => {
    const s = mem();
    ok(initializeWorkspace(s));
    const raw = s.getItem(STORAGE_KEY)!;
    const parsed = JSON.parse(raw);
    parsed.records = parsed.records.filter((r: { month: number }) => r.month === 11);
    parsed.records.push({
      clientId: "a",
      marketplaceId: "shopee:a",
      year: 2026,
      month: 10,
      pairsSold: 1,
      revenueCents: 1,
      adsSpendCents: 1,
    });
    s.setItem(STORAGE_KEY, JSON.stringify(parsed));
    const kept = s.getItem(STORAGE_KEY);
    expect(moveLegacyRecords(s, "a", "shopee:a").ok).toBe(true); // outubro só existe no canal: sem conflito
    s.setItem(STORAGE_KEY, kept!);
    ok(
      saveMarketRecord(
        s,
        {
          clientId: "a",
          marketplaceId: "meli:a",
          year: 2026,
          month: 9,
          pairsSold: 1,
          revenueCents: 1,
          adsSpendCents: 1,
        },
        null,
      ),
    );
    const parsed2 = JSON.parse(s.getItem(STORAGE_KEY)!);
    parsed2.records.push({
      clientId: "a",
      marketplaceId: "legacy:a",
      year: 2026,
      month: 9,
      pairsSold: 2,
      revenueCents: 2,
      adsSpendCents: 2,
    });
    s.setItem(STORAGE_KEY, JSON.stringify(parsed2));
    const raw2 = s.getItem(STORAGE_KEY);
    expect(moveLegacyRecords(s, "a", "meli:a").ok).toBe(false);
    expect(s.getItem(STORAGE_KEY)).toBe(raw2);
  });
});
