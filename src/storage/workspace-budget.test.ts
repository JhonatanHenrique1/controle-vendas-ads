import { describe, expect, it } from "vitest";
import { budgetFor, GENERAL } from "../domain/marketplace";
import { STORAGE_KEY, type StorageLike } from "./base";
import {
  commitWorkspace,
  distributeWorkspaceMonth,
  initializeWorkspace,
  loadWorkspace,
  recordSetSignature,
  removeWorkspaceMonth,
  SAFETY_KEY,
  setWorkspaceLimit,
} from "./workspace";
import { type WorkspaceResult } from "./workspaceFormat";
const period = { year: 2026, month: 11 };
const today = { ...period, day: 4 };
const record = { clientId: "a", ...period, pairsSold: 150, revenueCents: 900000, adsSpendCents: 90000 };
class Memory implements StorageLike {
  values = new Map([
    [STORAGE_KEY, JSON.stringify({ schemaVersion: 2, clients: [{ id: "a", name: "A" }], records: [record] })],
  ]);
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}
const ok = (r: WorkspaceResult) => {
  if (!r.ok) throw Error(r.reason);
  return r.base;
};
const load = (s: StorageLike) => {
  const r = loadWorkspace(s);
  if (r.status !== "ready") throw Error(r.status);
  return r.base;
};
describe("orçamento v3 e proteções adicionais", () => {
  it("metas próprias e padrão são ponderadas pelos pares de cada canal", () => {
    const s = new Memory(),
      prior = load(s).records;
    ok(
      distributeWorkspaceMonth(
        s,
        "a",
        period,
        [
          { ...record, marketplaceId: "shopee:a", pairsSold: 100, revenueCents: 600000, adsSpendCents: 60000 },
          { ...record, marketplaceId: "meli:a", pairsSold: 50, revenueCents: 300000, adsSpendCents: 30000 },
        ],
        recordSetSignature(prior),
      ),
    );
    ok(setWorkspaceLimit(s, "a", period, GENERAL, 500));
    const base = ok(setWorkspaceLimit(s, "a", period, "shopee:a", 400));
    expect(budgetFor(base, "a", GENERAL, period, today)).toMatchObject({
      kind: "ready",
      capSoFar: 65000n,
      projectedCap: 650000n,
      remainingMonth: 560000n,
      remainingDaily: 20740n,
    });
  });
  it.each([0, 1])(
    "não libera orçamento adicional quando a meta é %i centavo e o gasto já ultrapassa o teto mensal",
    cents => {
      const s = new Memory();
      const base = ok(setWorkspaceLimit(s, "a", period, GENERAL, cents));
      expect(budgetFor(base, "a", GENERAL, period, today)).toMatchObject({ kind: "ready", remainingMonth: 0n });
    },
  );
  it("não anuncia sucesso se o armazenamento ignora a escrita principal", () => {
    const s = new Memory();
    const raw = s.getItem(STORAGE_KEY);
    s.setItem = (key, value) => {
      if (key !== STORAGE_KEY) s.values.set(key, value);
    };
    expect(initializeWorkspace(s).ok).toBe(false);
    expect(s.getItem(STORAGE_KEY)).toBe(raw);
  });
  it("guarda somente as cinco cópias locais mais recentes", () => {
    const s = new Memory();
    ok(initializeWorkspace(s));
    for (let value = 0; value < 8; value++) {
      const latest = load(s);
      const next = { ...latest, limits: { [JSON.stringify(["a", 2026, 11, GENERAL])]: value } };
      ok(commitWorkspace(s, next, "importar", s.getItem(STORAGE_KEY)));
    }
    expect(JSON.parse(s.getItem(SAFETY_KEY)!)).toHaveLength(5);
  });
  it("não exclui competências inválidas ou clientes removidos", () => {
    const s = new Memory();
    const before = s.getItem(STORAGE_KEY);
    expect(removeWorkspaceMonth(s, "a", GENERAL, { year: 2026, month: 13 }).ok).toBe(false);
    expect(removeWorkspaceMonth(s, "removido", GENERAL, period).ok).toBe(false);
    expect(s.getItem(STORAGE_KEY)).toBe(before);
  });
});

it("mantém a base v4 se a cópia de segurança falhar e depois grava percentual no v5", () => {
  const storage = new Memory();
  const raw = JSON.stringify({ ...load(storage), schemaVersion: 4 });
  storage.setItem(STORAGE_KEY, raw);
  const write = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (key !== SAFETY_KEY) write(key, value);
  };
  expect(setWorkspaceLimit(storage, "a", period, GENERAL, { mode: "percent", units: 30_125 }).ok).toBe(false);
  expect(storage.getItem(STORAGE_KEY)).toBe(raw);
  storage.setItem = write;
  const base = ok(setWorkspaceLimit(storage, "a", period, GENERAL, { mode: "percent", units: 30_125 }));
  expect(base.schemaVersion).toBe(6);
  expect(JSON.parse(storage.getItem(SAFETY_KEY)!)[0].raw).toBe(raw);
  expect(budgetFor(load(storage), "a", GENERAL, period, today)).toMatchObject({ capSoFar: 27112n });
});
