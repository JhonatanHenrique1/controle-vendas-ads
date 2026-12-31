import { describe, expect, it } from "vitest";
import { goalKey } from "../domain/goal";
import { limitKey, savedRecord } from "../domain/marketplace";
import { weekStart } from "../domain/weekly";
import { sampleBase } from "../testing/sampleBase";
import { STORAGE_KEY } from "./base";
import {
  commitWorkspace,
  createWorkspaceClient,
  distributeWorkspaceMonth,
  loadWorkspace,
  removeWorkspaceDay,
  removeWorkspaceEntity,
  removeWorkspaceMonth,
  renameWorkspaceEntity,
  saveMarketRecord,
  saveMarketRecords,
  saveWorkspaceWeek,
  undoLastChange,
  setWorkspaceGoal,
  setWorkspaceLimit,
} from "./workspace";
import { workspaceKey } from "./nativeWorkspace";
import { exportWorkspace, parseWorkspace, type WorkspaceResult } from "./workspaceFormat";

const DEC = { year: 2026, month: 12 };
const memory = () => {
  const data = new Map([[STORAGE_KEY, JSON.stringify(sampleBase())]]);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};
const base = (result: WorkspaceResult) => {
  if (!result.ok) throw Error(result.reason);
  return result.base;
};
const reason = (result: WorkspaceResult) => (result.ok ? "" : result.reason);

describe("renomear cliente e marketplace", () => {
  it("muda só o nome: lançamentos, tetos e diários continuam ligados", () => {
    const storage = memory(),
      before = sampleBase();
    const renamed = base(renameWorkspaceEntity(storage, "client", "alfa", "  Loja Alfa Centro "));
    expect(renamed.clients.find(c => c.id === "alfa")).toEqual({ id: "alfa", name: "Loja Alfa Centro" });
    const market = base(renameWorkspaceEntity(storage, "marketplace", "alfa-0", "Shopee Oficial"));
    expect(market.marketplaces.find(m => m.id === "alfa-0")?.name).toBe("Shopee Oficial");
    expect(market.records).toEqual(renamed.records);
    expect({ records: market.records.length, limits: market.limits, daily: market.dailyRecords.length }).toEqual({
      records: before.records.length,
      limits: before.limits,
      daily: before.dailyRecords.length,
    });
  });

  it("recusa nome vazio, longo ou já usado, sem diferenciar maiúsculas", () => {
    const storage = memory();
    expect(reason(renameWorkspaceEntity(storage, "client", "alfa", " "))).toContain("1 a 80");
    expect(reason(renameWorkspaceEntity(storage, "marketplace", "alfa-0", "x".repeat(41)))).toContain("1 a 40");
    expect(reason(renameWorkspaceEntity(storage, "client", "alfa", "loja beta & filhos"))).toContain(
      "Já existe um cliente",
    );
    const other = loadWorkspace(storage);
    if (other.status !== "ready") throw Error("base");
    const second = other.base.marketplaces.find(m => m.id === "alfa-1")!.name;
    expect(reason(renameWorkspaceEntity(storage, "marketplace", "alfa-0", second.toUpperCase()))).toContain(
      "Já existe um marketplace",
    );
    expect(storage.data.get(STORAGE_KEY)).toBe(JSON.stringify(sampleBase()));
  });

  it("aceita trocar só maiúsculas do próprio nome e recusa os lançamentos anteriores", () => {
    const storage = memory();
    expect(
      base(renameWorkspaceEntity(storage, "client", "alfa", "LOJA ALFA")).clients.find(c => c.id === "alfa")?.name,
    ).toBe("LOJA ALFA");
    expect(renameWorkspaceEntity(storage, "marketplace", "legacy:alfa", "Outro").ok).toBe(false);
    expect(renameWorkspaceEntity(storage, "client", "sumiu", "Outro").ok).toBe(false);
  });

  it("cliente novo com nome repetido é recusado", () => {
    expect(reason(createWorkspaceClient(memory(), "loja alfa"))).toContain("Já existe um cliente");
  });
});

describe("desfazer a última exclusão", () => {
  const raw = (storage: ReturnType<typeof memory>) => storage.data.get(STORAGE_KEY)!;
  it.each([
    ["mês de todos os marketplaces", (s: ReturnType<typeof memory>) => removeWorkspaceMonth(s, "alfa", "geral", DEC)],
    ["cliente", (s: ReturnType<typeof memory>) => removeWorkspaceEntity(s, "client", "alfa")],
    ["marketplace", (s: ReturnType<typeof memory>) => removeWorkspaceEntity(s, "marketplace", "alfa-0")],
    ["dia", (s: ReturnType<typeof memory>) => removeWorkspaceDay(s, sampleBase().dailyRecords[0]!)],
  ])("%s volta como estava", (_case, remove) => {
    const storage = memory(),
      before = loadWorkspace(storage);
    base(remove(storage));
    const restored = undoLastChange(storage, JSON.stringify(sampleBase()), raw(storage));
    expect(before.status === "ready" && base(restored)).toEqual(before.status === "ready" && before.base);
  });

  it("recusa se algo mudou depois da exclusão, para não apagar o que veio depois", () => {
    const storage = memory();
    base(removeWorkspaceMonth(storage, "alfa", "geral", DEC));
    const afterRemoval = raw(storage);
    base(setWorkspaceLimit(storage, "alfa", DEC, "geral", 123));
    const result = undoLastChange(storage, JSON.stringify(sampleBase()), afterRemoval);
    expect(reason(result)).toContain("mudaram");
    expect(JSON.parse(raw(storage)).limits[limitKey("alfa", DEC)]).toBe(123);
  });

  it("estado anterior ilegível não altera nada", () => {
    const storage = memory(),
      before = raw(storage);
    expect(undoLastChange(storage, "{", before).ok).toBe(false);
    expect(raw(storage)).toBe(before);
  });
});

describe("rascunho sobre dados que mudaram na mesma janela", () => {
  // Excluir, digitar de novo, desfazer e salvar: a recusa protege o que voltou, mas não houve outra janela.
  it("mês, semana, dia e distribuição recusam sem culpar outra janela", () => {
    const storage = memory(),
      before = storage.data.get(STORAGE_KEY),
      data = sampleBase(),
      day = data.dailyRecords[0]!;
    const month = savedRecord(data, "alfa", "alfa-0", DEC)!,
      start = weekStart(day.date);
    const refused = [
      saveMarketRecord(storage, { ...month, pairsSold: 100 }, null),
      saveWorkspaceWeek(storage, day.clientId, day.marketplaceId, start, [day], "[]"),
      removeWorkspaceDay(storage, { ...day, pairsSold: day.pairsSold + 1 }),
      distributeWorkspaceMonth(storage, "alfa", DEC, [month], "[]"),
      commitWorkspace(storage, data, "importar", "{}"),
    ].map(reason);
    for (const text of refused) {
      expect(text).toMatch(/mud(ou|aram)/);
      expect(text).not.toContain("outra janela");
    }
    expect(refused[0]).toContain("Seu rascunho foi mantido");
    expect(storage.data.get(STORAGE_KEY)).toBe(before);
  });
});

describe("lançamento salvo de um canal", () => {
  it("acha pelo cliente, canal e mês", () => {
    const data = sampleBase();
    expect(savedRecord(data, "alfa", "alfa-0", DEC)?.marketplaceId).toBe("alfa-0");
    expect(savedRecord(data, "beta", "alfa-0", DEC)).toBeNull();
    expect(savedRecord(data, null, "alfa-0", DEC)).toBeNull();
  });
});

describe("lançamento rápido: vários canais de uma vez", () => {
  const saved = (id: string) => savedRecord(sampleBase(), "alfa", id, DEC)!;
  it("grava todos em uma operação e não toca nos outros", () => {
    const storage = memory(),
      before = sampleBase();
    const rows = ["alfa-0", "alfa-1"].map(id => ({ record: { ...saved(id), pairsSold: 999 }, expected: saved(id) }));
    const after = base(saveMarketRecords(storage, rows));
    expect(after.records).toHaveLength(before.records.length);
    expect(["alfa-0", "alfa-1"].map(id => savedRecord(after, "alfa", id, DEC)!.pairsSold)).toEqual([999, 999]);
    expect(savedRecord(after, "alfa", "alfa-2", DEC)).toEqual(saved("alfa-2"));
  });
  it("se um canal mudou depois de aberto, nenhum é gravado", () => {
    const storage = memory(),
      before = storage.data.get(STORAGE_KEY);
    const rows = [
      { record: { ...saved("alfa-0"), pairsSold: 999 }, expected: saved("alfa-0") },
      { record: { ...saved("alfa-1"), pairsSold: 999 }, expected: { ...saved("alfa-1"), pairsSold: 1 } },
    ];
    expect(reason(saveMarketRecords(storage, rows))).toContain("mudou depois que você começou a digitar");
    expect(storage.data.get(STORAGE_KEY)).toBe(before);
  });
});

describe("meta do mês", () => {
  it("grava, remove e some junto com o cliente", () => {
    const storage = memory();
    const set = base(setWorkspaceGoal(storage, "alfa", DEC, 5_000_000));
    expect(set.goals).toEqual({ [goalKey("alfa", DEC)]: 5_000_000 });
    expect(workspaceKey(set)).not.toBe(workspaceKey(sampleBase()));
    expect(parseWorkspace(exportWorkspace(set))).toMatchObject({ ok: true, base: { goals: set.goals } });
    expect(base(setWorkspaceGoal(storage, "alfa", DEC, null)).goals).toBeUndefined();
    base(setWorkspaceGoal(storage, "alfa", DEC, 5_000_000));
    expect(base(removeWorkspaceEntity(storage, "client", "alfa")).goals).toBeUndefined();
  });
  it("recusa meta inválida e arquivo com meta de cliente que não existe", () => {
    expect(reason(setWorkspaceGoal(memory(), "alfa", DEC, 0))).toContain("meta");
    expect(parseWorkspace(JSON.stringify({ ...sampleBase(), goals: { [goalKey("outro", DEC)]: 5 } }))).toMatchObject({
      ok: false,
    });
  });
});
