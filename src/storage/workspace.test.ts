import { describe, expect, it } from "vitest";
import { budgetFor, GENERAL, limitKey, scopedRecords, type MarketRecord } from "../domain/marketplace";
import { STORAGE_KEY, type StorageLike } from "./base";
import {
  commitWorkspace,
  createMarketplace,
  createWorkspaceClient,
  distributeWorkspaceMonth,
  initializeWorkspace,
  loadWorkspace,
  recordSetSignature,
  removeWorkspaceDay,
  removeWorkspaceEntity,
  removeWorkspaceMonth,
  SAFETY_KEY,
  saveMarketRecord,
  saveWorkspaceWeek,
  setWorkspaceLimit,
} from "./workspace";
import { emptyWorkspace, exportWorkspace, parseWorkspace, type WorkspaceResult } from "./workspaceFormat";
import { dailySignature, type DailyRecord } from "../domain/weekly";
import { compareBackupContent } from "./nativeWorkspace";

const NOV = { year: 2026, month: 11 };
const TODAY = { ...NOV, day: 4 };
const oldRecord = { clientId: "a", ...NOV, pairsSold: 150, revenueCents: 900_000, adsSpendCents: 90_000 };
const oldBase = {
  schemaVersion: 2,
  clients: [
    { id: "a", name: "Operação A" },
    { id: "b", name: "Operação B" },
  ],
  records: [oldRecord, { ...oldRecord, clientId: "b", pairsSold: 50 }],
};
class MemoryStorage implements StorageLike {
  values = new Map<string, string>();
  fail = false;
  constructor(raw: string | null = JSON.stringify(oldBase)) {
    if (raw !== null) this.values.set(STORAGE_KEY, raw);
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.fail) throw new DOMException("cheio", "QuotaExceededError");
    this.values.set(key, value);
  }
}
const ok = (r: WorkspaceResult) => {
  if (!r.ok) throw Error(r.reason);
  return r.base;
};
const load = (storage: StorageLike) => {
  const r = loadWorkspace(storage);
  if (r.status !== "ready") throw Error(r.status);
  return r.base;
};

describe("migração e validação v4", () => {
  it("v2 preserva todos os IDs, competências e centavos, um registro por registro antigo", () => {
    const result = ok(parseWorkspace(JSON.stringify(oldBase)));
    expect(result.records).toHaveLength(2);
    expect(result.records[0]).toMatchObject({ ...oldRecord, marketplaceId: "legacy:a" });
    expect(result.clients).toEqual(oldBase.clients);
    expect(scopedRecords(result, "a", GENERAL)[0]).toMatchObject({
      pairsSold: 150,
      revenueCents: 900_000,
      adsSpendCents: 90_000,
    });
    expect(result.limits).toEqual({});
  });
  it("v1 é reconhecido como Minha operação", () => {
    const base = ok(parseWorkspace(JSON.stringify({ schemaVersion: 1, records: [oldRecord] })));
    expect(base.clients[0]!.name).toBe("Minha operação");
    expect(base.records[0]!.marketplaceId).toBe("legacy:legacy-client");
  });
  it("leitura não grava; inicialização guarda v2 bruto e só então escreve v4", () => {
    const storage = new MemoryStorage();
    const raw = storage.getItem(STORAGE_KEY);
    expect(loadWorkspace(storage).status).toBe("ready");
    expect(storage.getItem(STORAGE_KEY)).toBe(raw);
    ok(initializeWorkspace(storage));
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).schemaVersion).toBe(6);
    expect(JSON.parse(storage.getItem(SAFETY_KEY)!)[0].raw).toBe(raw);
  });
  it("base vazia fica vazia, sem exemplos", () => {
    const storage = new MemoryStorage(null);
    expect(ok(initializeWorkspace(storage))).toEqual(emptyWorkspace());
    expect(ok(initializeWorkspace(storage)).clients).toHaveLength(0);
  });
  it.each(["{broken", JSON.stringify({ schemaVersion: 4 }), JSON.stringify({ ...oldBase, app: "outro-app" })])(
    "recusa dados inválidos sem sobrescrever %s",
    raw => {
      const storage = new MemoryStorage(raw);
      expect(initializeWorkspace(storage).ok).toBe(false);
      expect(storage.getItem(STORAGE_KEY)).toBe(raw);
    },
  );
  it("recusa duplicados, órfãos e nomes duplicados por cliente", () => {
    const base = ok(parseWorkspace(JSON.stringify(oldBase)));
    expect(parseWorkspace(JSON.stringify({ ...base, records: [...base.records, base.records[0]] })).ok).toBe(false);
    expect(
      parseWorkspace(JSON.stringify({ ...base, records: [{ ...base.records[0], marketplaceId: "ausente" }] })).ok,
    ).toBe(false);
    expect(
      parseWorkspace(
        JSON.stringify({
          ...base,
          marketplaces: [...base.marketplaces, { id: "extra", clientId: "a", name: "Shopee", kind: "marketplace" }],
        }),
      ).ok,
    ).toBe(false);
  });
  it("remove campos derivados e extras ao validar e exportar", () => {
    const base = ok(parseWorkspace(JSON.stringify(oldBase)));
    const result = ok(
      parseWorkspace(
        JSON.stringify({ ...base, projection: 999, records: base.records.map(r => ({ ...r, profit: 100 })) }),
      ),
    );
    expect(JSON.stringify(result)).not.toMatch(/projection|profit/);
  });
  it("IDs com separadores não colidem nos limites", () => {
    expect(limitKey("a/b", NOV, "c")).not.toBe(limitKey("a", NOV, "b/c"));
  });
  it("limites inválidos não entram no backup", () => {
    const base = ok(parseWorkspace(JSON.stringify(oldBase)));
    expect(parseWorkspace(JSON.stringify({ ...base, limits: { [limitKey("a", NOV)]: -1 } })).ok).toBe(false);
    expect(parseWorkspace(JSON.stringify({ ...base, limits: { [limitKey("a", NOV, "ausente")]: 500 } })).ok).toBe(
      false,
    );
  });
  it("recusa total migrado coexistindo com lançamento por canal no mesmo mês", () => {
    const base = ok(parseWorkspace(JSON.stringify(oldBase)));
    const record = { ...base.records[0]!, marketplaceId: "shopee:a" };
    const raw = JSON.stringify({ ...base, records: [...base.records, record] });
    const storage = new MemoryStorage(raw);
    expect(parseWorkspace(raw)).toMatchObject({ ok: false, reason: expect.stringContaining("contagem em dobro") });
    expect(initializeWorkspace(storage).ok).toBe(false);
    expect(storage.getItem(STORAGE_KEY)).toBe(raw);
  });
  it("recusa duas identificações do mesmo teto após a normalização", () => {
    const base = ok(parseWorkspace(JSON.stringify(oldBase)));
    const limits = { [limitKey("a", NOV)]: 100, '["a", 2026, 11, "geral"]': 200 };
    expect(parseWorkspace(JSON.stringify({ ...base, limits }))).toMatchObject({
      ok: false,
      reason: expect.stringContaining("mais de uma vez"),
    });
  });
});

describe("persistência dos diários e migração v4", () => {
  const row: DailyRecord = {
    clientId: "a",
    marketplaceId: "meli:a",
    date: "2026-11-02",
    pairsSold: 10,
    revenueCents: 10000,
    adsSpendCents: 1000,
  };
  it("v3 migra só em memória, preserva totais e guarda o bruto antes da escrita", () => {
    const v3 = { ...ok(parseWorkspace(JSON.stringify(oldBase))), schemaVersion: 3 } as Record<string, unknown>;
    delete v3.dailyRecords;
    const raw = JSON.stringify(v3),
      storage = new MemoryStorage(raw),
      result = loadWorkspace(storage);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw Error();
    expect(result.sourceVersion).toBe(3);
    expect(result.base.dailyRecords).toEqual([]);
    expect(result.base.records).toEqual(v3.records);
    expect(storage.getItem(STORAGE_KEY)).toBe(raw);
    ok(initializeWorkspace(storage));
    expect(storage.getItem(SAFETY_KEY)).toContain('"reason":"migrar"');
    expect(load(storage).schemaVersion).toBe(6);
  });
  it("salva, atualiza e exporta diários sem alterar um centavo dos mensais", () => {
    const storage = new MemoryStorage(),
      before = load(storage);
    let base = ok(saveWorkspaceWeek(storage, "a", "meli:a", "2026-11-02", [row], dailySignature([])));
    base = ok(
      saveWorkspaceWeek(storage, "a", "meli:a", "2026-11-02", [{ ...row, revenueCents: 10001 }], dailySignature([row])),
    );
    expect(base.dailyRecords).toHaveLength(1);
    expect(base.records).toEqual(before.records);
    expect(base.limits).toEqual(before.limits);
    expect(ok(parseWorkspace(exportWorkspace(base))).dailyRecords).toEqual(base.dailyRecords);
    expect(
      compareBackupContent(base, "b.json", new Date(), exportWorkspace({ ...base, dailyRecords: [row] })).status,
    ).toBe("different");
  });
  it("detecta conflito da semana editada, mas preserva escrita independente de outro canal", () => {
    const storage = new MemoryStorage();
    ok(
      saveWorkspaceWeek(
        storage,
        "a",
        "shopee:a",
        "2026-11-02",
        [{ ...row, marketplaceId: "shopee:a" }],
        dailySignature([]),
      ),
    );
    let base = ok(saveWorkspaceWeek(storage, "a", "meli:a", "2026-11-02", [row], dailySignature([])));
    expect(base.dailyRecords).toHaveLength(2);
    expect(
      saveWorkspaceWeek(storage, "a", "meli:a", "2026-11-02", [{ ...row, pairsSold: 20 }], dailySignature([])).ok,
    ).toBe(false);
    expect(removeWorkspaceDay(storage, { ...row, pairsSold: 20 }).ok).toBe(false);
    base = ok(removeWorkspaceDay(storage, row));
    expect(base.dailyRecords).toHaveLength(1);
    expect(base.dailyRecords[0]!.marketplaceId).toBe("shopee:a");
  });
  it("recusa v4 incompleto, datas inválidas, órfãos, duplicatas e frações", () => {
    const base = ok(parseWorkspace(JSON.stringify(oldBase)));
    for (const rows of [
      [row, row],
      [{ ...row, date: "2026-02-29" }],
      [{ ...row, clientId: "b" }],
      [{ ...row, pairsSold: 0.5 }],
      [{ ...row, marketplaceId: "legacy:a" }],
    ])
      expect(parseWorkspace(JSON.stringify({ ...base, dailyRecords: rows })).ok).toBe(false);
    const invalid = { ...base } as Record<string, unknown>;
    delete invalid.dailyRecords;
    expect(parseWorkspace(JSON.stringify(invalid)).ok).toBe(false);
    expect(loadWorkspace(new MemoryStorage(JSON.stringify({ ...base, schemaVersion: 7 })))).toMatchObject({
      status: "invalid",
      newer: true,
    });
  });
  it("excluir mês preserva diários; excluir cliente remove somente os diários dele", () => {
    const storage = new MemoryStorage();
    ok(saveWorkspaceWeek(storage, "a", "meli:a", "2026-11-02", [row], dailySignature([])));
    const monthDeleted = ok(removeWorkspaceMonth(storage, "a", GENERAL, NOV));
    expect(monthDeleted.dailyRecords).toEqual([row]);
    const removed = ok(removeWorkspaceEntity(storage, "client", "a"));
    expect(removed.dailyRecords).toEqual([]);
    expect(removed.clients.map(c => c.id)).toEqual(["b"]);
  });
  it("falha de quota não anuncia escrita nem troca os dados diários", () => {
    const storage = new MemoryStorage();
    const raw = storage.getItem(STORAGE_KEY);
    storage.fail = true;
    expect(saveWorkspaceWeek(storage, "a", "meli:a", "2026-11-02", [row], dailySignature([])).ok).toBe(false);
    expect(storage.getItem(STORAGE_KEY)).toBe(raw);
  });
});

describe("gravação, conflitos e proteção contra duplicidade", () => {
  it("falha de quota ao proteger a migração mantém a base antiga intacta", () => {
    const storage = new MemoryStorage();
    const raw = storage.getItem(STORAGE_KEY);
    storage.fail = true;
    expect(initializeWorkspace(storage).ok).toBe(false);
    expect(storage.getItem(STORAGE_KEY)).toBe(raw);
  });
  it("não sobrescreve alteração entre leitura e commit", () => {
    const storage = new MemoryStorage();
    const before = storage.getItem(STORAGE_KEY);
    const base = ok(parseWorkspace(before!));
    storage.setItem(STORAGE_KEY, JSON.stringify({ ...oldBase, records: [] }));
    expect(commitWorkspace(storage, base, "salvar", before).ok).toBe(false);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).records).toHaveLength(0);
  });
  it("impede lançar um canal sobre o consolidado do mesmo mês", () => {
    const storage = new MemoryStorage();
    expect(saveMarketRecord(storage, { ...oldRecord, marketplaceId: "shopee:a" }, null).ok).toBe(false);
    expect(load(storage).records).toHaveLength(2);
  });
  it("atualiza o consolidado sem duplicar e rejeita rascunho baseado em valor antigo", () => {
    const storage = new MemoryStorage();
    const prior = load(storage).records[0]!;
    ok(saveMarketRecord(storage, { ...prior, pairsSold: 200 }, prior));
    expect(load(storage).records).toHaveLength(2);
    expect(saveMarketRecord(storage, { ...prior, pairsSold: 300 }, prior).ok).toBe(false);
    expect(load(storage).records.find(r => r.clientId === "a")!.pairsSold).toBe(200);
  });
  it("novo mês vazio pode ser lançado por marketplace; total é calculado automaticamente", () => {
    const storage = new MemoryStorage();
    ok(saveMarketRecord(storage, { ...oldRecord, month: 12, marketplaceId: "shopee:a" }, null));
    ok(saveMarketRecord(storage, { ...oldRecord, month: 12, marketplaceId: "meli:a" }, null));
    expect(scopedRecords(load(storage), "a", GENERAL)[0]!.pairsSold).toBe(300);
    expect(saveMarketRecord(storage, { ...oldRecord, month: 12, marketplaceId: "legacy:a" }, null).ok).toBe(false);
  });
  it("restaurar backup inclui marketplaces e metas e aceita v1/v2", () => {
    const storage = new MemoryStorage();
    const base = ok(setWorkspaceLimit(storage, "a", NOV, GENERAL, 500));
    const restored = ok(parseWorkspace(exportWorkspace(base)));
    expect(restored).toEqual(base);
    expect(restored.limits[limitKey("a", NOV)]).toBe(500);
  });
  it("cliente removido não pode ser ressuscitado por uma aba antiga", () => {
    const storage = new MemoryStorage();
    const before = load(storage).records[0]!;
    ok(removeWorkspaceEntity(storage, "client", "a"));
    expect(saveMarketRecord(storage, before, before).ok).toBe(false);
    expect(load(storage).clients.map(c => c.id)).toEqual(["b"]);
  });
  it("metas variam por cliente, marketplace e mês", () => {
    const storage = new MemoryStorage();
    ok(setWorkspaceLimit(storage, "a", NOV, GENERAL, 500));
    const budget = budgetFor(load(storage), "a", GENERAL, NOV, TODAY);
    expect(budget).toMatchObject({
      kind: "ready",
      capSoFar: 75_000n,
      balanceNow: -15_000n,
      projectedCap: 750_000n,
      remainingMonth: 660_000n,
    });
    expect(budgetFor(load(storage), "b", GENERAL, NOV, TODAY).kind).toBe("missingLimit");
  });
  it("exclusão de marketplace limpa seus registros e limites e guarda cópia", () => {
    const storage = new MemoryStorage();
    ok(setWorkspaceLimit(storage, "a", NOV, "shopee:a", 0));
    const result = ok(removeWorkspaceEntity(storage, "marketplace", "shopee:a"));
    expect(result.marketplaces.some(m => m.id === "shopee:a")).toBe(false);
    expect(result.limits[limitKey("a", NOV, "shopee:a")]).toBeUndefined();
    expect(storage.getItem(SAFETY_KEY)).toContain("excluir-marketplace");
  });
  it("Não separado não pode ser excluído", () => {
    expect(removeWorkspaceEntity(new MemoryStorage(), "marketplace", "legacy:a").ok).toBe(false);
  });
  it("CRUD básico e cascata não deixam exemplos ou registros órfãos", () => {
    const storage = new MemoryStorage(null);
    let base = ok(createWorkspaceClient(storage, "Cliente novo"));
    const id = base.clients[0]!.id;
    base = ok(createMarketplace(storage, id, "Site próprio"));
    expect(base.marketplaces).toHaveLength(5);
    expect(createMarketplace(storage, id, "site próprio").ok).toBe(false);
    base = ok(removeWorkspaceEntity(storage, "client", id));
    expect(base).toEqual(emptyWorkspace());
    expect(ok(initializeWorkspace(storage)).clients).toHaveLength(0);
  });
  it("excluir um mês de canal não exclui outro mês ou outro cliente", () => {
    const storage = new MemoryStorage();
    ok(removeWorkspaceMonth(storage, "a", GENERAL, NOV));
    expect(load(storage).records.map(r => r.clientId)).toEqual(["b"]);
  });
});

describe("distribuição sem perda dos totais originais", () => {
  const parts: MarketRecord[] = [
    { ...oldRecord, marketplaceId: "shopee:a", pairsSold: 100, revenueCents: 600_000, adsSpendCents: 60_000 },
    { ...oldRecord, marketplaceId: "meli:a", pairsSold: 50, revenueCents: 300_000, adsSpendCents: 30_000 },
  ];
  it("distribuir mantém exatamente os três totais e remove somente o consolidado do mês", () => {
    const storage = new MemoryStorage();
    const old = load(storage);
    const signature = recordSetSignature(old.records.filter(r => r.clientId === "a"));
    const base = ok(distributeWorkspaceMonth(storage, "a", NOV, parts, signature));
    expect(scopedRecords(base, "a", GENERAL)[0]).toMatchObject({
      pairsSold: 150,
      revenueCents: 900_000,
      adsSpendCents: 90_000,
    });
    expect(base.records.some(r => r.clientId === "a" && r.marketplaceId === "legacy:a")).toBe(false);
    expect(base.records.filter(r => r.clientId === "b")).toHaveLength(1);
    expect(storage.getItem(SAFETY_KEY)).toContain("distribuir-mes");
  });
  it("leva o teto legado aos destinos sem limite próprio", () => {
    const storage = new MemoryStorage();
    ok(setWorkspaceLimit(storage, "a", NOV, "legacy:a", 100));
    ok(setWorkspaceLimit(storage, "a", NOV, "meli:a", 150));
    const current = load(storage).records.filter(r => r.clientId === "a");
    const base = ok(distributeWorkspaceMonth(storage, "a", NOV, parts, recordSetSignature(current)));
    expect(base.limits[limitKey("a", NOV, "shopee:a")]).toBe(100);
    expect(base.limits[limitKey("a", NOV, "meli:a")]).toBe(150);
    expect(base.limits[limitKey("a", NOV, "legacy:a")]).toBeUndefined();
  });
  it.each(["pairsSold", "revenueCents", "adsSpendCents"] as const)("recusa diferença de uma unidade em %s", field => {
    const storage = new MemoryStorage();
    const before = storage.getItem(STORAGE_KEY);
    const signature = recordSetSignature(load(storage).records.filter(r => r.clientId === "a"));
    const changed = [{ ...parts[0]!, [field]: parts[0]![field] + 1 }, parts[1]!];
    expect(distributeWorkspaceMonth(storage, "a", NOV, changed, signature).ok).toBe(false);
    expect(storage.getItem(STORAGE_KEY)).toBe(before);
  });
  it("recusa distribuição iniciada antes de uma atualização concorrente", () => {
    const storage = new MemoryStorage();
    const prior = load(storage).records[0]!;
    const signature = recordSetSignature([prior]);
    ok(saveMarketRecord(storage, { ...prior, pairsSold: 200 }, prior));
    expect(distributeWorkspaceMonth(storage, "a", NOV, parts, signature).ok).toBe(false);
  });
});

it("lê tetos em centavos do formato 4 e restaura o percentual do formato 5", () => {
  const base = ok(parseWorkspace(JSON.stringify(oldBase)));
  const key = limitKey("a", NOV);
  const old = { ...base, schemaVersion: 4, limits: { [key]: 321 } };
  const migrated = ok(parseWorkspace(JSON.stringify(old)));
  expect(migrated.schemaVersion).toBe(6);
  expect(migrated.limits[key]).toBe(321);
  const limit = { mode: "percent", units: 21_255 } as const;
  const newer = { ...migrated, limits: { [key]: limit } };
  expect(ok(parseWorkspace(exportWorkspace(newer))).limits[key]).toEqual(limit);
  expect(parseWorkspace(JSON.stringify({ ...newer, schemaVersion: 4 })).ok).toBe(false);
  for (const units of [-1, 1_000_001, 2.5, "500"]) {
    expect(parseWorkspace(JSON.stringify({ ...newer, limits: { [key]: { ...limit, units } } })).ok).toBe(false);
  }
});
