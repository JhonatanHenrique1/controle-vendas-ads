import { beforeEach, describe, expect, it, vi } from "vitest";
import { GENERAL, type Workspace } from "../domain/marketplace";
import { STORAGE_KEY } from "../storage/base";
import {
  commitWorkspace,
  createWorkspaceClient,
  loadWorkspace,
  removeWorkspaceMonth,
  undoLastChange,
} from "../storage/workspace";
import { parseWorkspace, type WorkspaceResult } from "../storage/workspaceFormat";
import { sampleBase } from "../testing/sampleBase";
import { afterUndo, protectOperation, UNDO, undoPoint, type OpenView } from "./protectedOperation";

const native = vi.hoisted(() => ({ isTauri: vi.fn(() => true), invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => native);
beforeEach(() => {
  native.isTauri.mockReturnValue(true);
  native.invoke.mockReset().mockResolvedValue("ok");
});

const DEC = { year: 2026, month: 12 };
const EMPTY = { pairs: "", revenue: "", ads: "" };
const base = (result: WorkspaceResult) => {
  if (!result.ok) throw Error(result.reason);
  return result.base;
};
const memory = () => {
  // O texto salvo é sempre o que o sistema grava, com os campos na ordem dele.
  const data = new Map([[STORAGE_KEY, JSON.stringify(base(parseWorkspace(JSON.stringify(sampleBase()))))]]);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};
type Memory = ReturnType<typeof memory>;
const raw = (storage: Memory) => storage.data.get(STORAGE_KEY)!;
const open = (change: Partial<OpenView> = {}): OpenView => ({
  clientId: "alfa",
  marketId: "alfa-0",
  period: DEC,
  draft: EMPTY,
  formDirty: false,
  dirty: false,
  ...change,
});
/** Só "Loja Gama", como em um backup de outra pessoa. */
const onlyGama = (): Workspace => ({
  ...sampleBase(),
  clients: [{ id: "gama", name: "Loja Gama" }],
  marketplaces: [
    { id: "legacy:gama", clientId: "gama", name: "Não separado", kind: "legacy" },
    { id: "gama-0", clientId: "gama", name: "Shopee", kind: "marketplace" },
  ],
  records: [],
  dailyRecords: [],
  limits: {},
});
/** Exclui dezembro e devolve o botão Desfazer dessa exclusão, pronto para clicar. */
function deleted(view: () => OpenView = () => open()) {
  const storage = memory(),
    lock = { current: false },
    before = raw(storage);
  const point = undoPoint(removeWorkspaceMonth(storage, "alfa", GENERAL, DEC), before)!;
  let undone = 0;
  const undo = () =>
    protectOperation({ storage, reason: UNDO, expectedRaw: point.after, lock, view }, () => {
      base(undoLastChange(storage, point.before, point.after));
      undone++;
    });
  return { storage, before, point, undo, times: () => undone };
}

describe("quando oferecer Desfazer", () => {
  it("importar uma base igual à aberta não oferece: voltaria a uma cópia antiga", () => {
    const storage = memory();
    base(removeWorkspaceMonth(storage, "alfa", GENERAL, DEC));
    const open = base(createWorkspaceClient(storage, "Cliente de hoje"));
    const before = raw(storage);
    expect(undoPoint(commitWorkspace(storage, open, "importar", before, true), before)).toBeNull();
    expect(raw(storage)).toBe(before);
  });
  it("sem base anterior, ou com a operação recusada, também não", () => {
    const storage = memory();
    expect(undoPoint(removeWorkspaceMonth(storage, "alfa", GENERAL, DEC), null)).toBeNull();
    expect(undoPoint({ ok: false, reason: "x" }, raw(storage))).toBeNull();
  });
});

describe("desfazer no programa instalado", () => {
  it("guarda em arquivo a base que vai ser trocada e só então volta", async () => {
    const { storage, before, point, undo } = deleted();
    native.invoke.mockImplementation(async () => void expect(raw(storage)).toBe(point.after));
    expect(await undo()).toBeNull();
    expect(native.invoke.mock.calls).toEqual([
      ["save_snapshot", expect.objectContaining({ reason: "desfazer", content: point.after })],
    ]);
    expect(raw(storage)).toBe(before);
  });
  it("sem conseguir guardar a cópia, nada muda e dá para tentar de novo", async () => {
    const { storage, before, point, undo } = deleted();
    native.invoke.mockRejectedValueOnce("disco cheio");
    expect(await undo()).toContain("Nada foi alterado");
    expect(raw(storage)).toBe(point.after);
    expect(await undo()).toBeNull();
    expect(raw(storage)).toBe(before);
  });
  it("algo salvo durante a espera cancela o Desfazer, sem falar em confirmar", async () => {
    const { storage, undo, times } = deleted();
    native.invoke.mockImplementation(async () => void base(createWorkspaceClient(storage, "Cliente de hoje")));
    const problem = await undo();
    expect(problem).toContain("não pode mais ser desfeita");
    expect(problem).not.toMatch(/confirm|outra janela/);
    expect(times()).toBe(0);
    expect(raw(storage)).toContain("Cliente de hoje");
  });
  it("algo salvo antes do clique também, sem gravar arquivo à toa", async () => {
    const { storage, undo } = deleted();
    base(createWorkspaceClient(storage, "Cliente de hoje"));
    expect(await undo()).toContain("não pode mais ser desfeita");
    expect(native.invoke).not.toHaveBeenCalled();
  });
  it("digitar durante a espera não impede: o rascunho continua na tela", async () => {
    let view = open();
    const { storage, before, undo } = deleted(() => view);
    native.invoke.mockImplementation(
      async () => void (view = open({ draft: { ...EMPTY, pairs: "1" }, formDirty: true, dirty: true })),
    );
    expect(await undo()).toBeNull();
    expect(raw(storage)).toBe(before);
  });
  it("dois cliques desfazem uma vez só", async () => {
    const { storage, before, undo, times } = deleted();
    expect(await Promise.all([undo(), undo()])).toEqual([null, null]);
    expect(times()).toBe(1);
    expect(native.invoke).toHaveBeenCalledTimes(1);
    await undo();
    expect(times()).toBe(1);
    expect(raw(storage)).toBe(before);
  });
  it("na versão navegador desfaz sem arquivo, e também uma vez só", async () => {
    native.isTauri.mockReturnValue(false);
    const { storage, before, undo, times } = deleted();
    await Promise.all([undo(), undo()]);
    expect(times()).toBe(1);
    expect(raw(storage)).toBe(before);
    expect(native.invoke).not.toHaveBeenCalled();
  });
});

describe("outras operações protegidas", () => {
  const remove = (storage: Memory, view: () => OpenView, action: () => void) =>
    protectOperation(
      { storage, reason: "excluir-mes", expectedRaw: raw(storage), lock: { current: false }, view },
      action,
    );
  it("formulário mudado durante a cópia cancela, porque a operação o descartaria", async () => {
    let view = open();
    native.invoke.mockImplementation(
      async () => void (view = open({ draft: { ...EMPTY, pairs: "1" }, formDirty: true, dirty: true })),
    );
    const action = vi.fn();
    expect(await remove(memory(), () => view, action)).toContain("confirme novamente");
    expect(action).not.toHaveBeenCalled();
  });
  it("base mudada durante a cópia cancela; sem mudança, a operação acontece", async () => {
    const storage = memory(),
      action = vi.fn();
    expect(await remove(storage, open, action)).toBeNull();
    expect(action).toHaveBeenCalledTimes(1);
    native.invoke.mockImplementation(async () => void base(createWorkspaceClient(storage, "Cliente de hoje")));
    expect(await remove(storage, open, action)).toContain("confirme novamente");
    expect(action).toHaveBeenCalledTimes(1);
  });
});

describe("tela depois de desfazer uma importação", () => {
  const draft = { ...EMPTY, pairs: "1234" };
  it("cliente que deixou de existir: volta ao anterior e separa o que foi digitado", () => {
    const view = open({ clientId: "gama", marketId: "gama-0", draft, formDirty: true, dirty: true });
    expect(afterUndo(sampleBase(), view)).toEqual({ reselect: true, rescue: draft });
  });
  it("marketplace que deixou de existir, ou só o teto digitado: volta sem rascunho do mês", () => {
    expect(afterUndo(sampleBase(), open({ marketId: "sumiu", dirty: true }))).toEqual({ reselect: true, rescue: null });
  });
  it("nenhum cliente aberto, com um rascunho ainda no aviso: volta ao que estava aberto", () => {
    expect(afterUndo(sampleBase(), open({ clientId: null, dirty: true }))).toEqual({ reselect: true, rescue: null });
  });
  it("cliente que continua: rascunho fica na tela; sem rascunho, volta ao que estava aberto", () => {
    expect(afterUndo(sampleBase(), open({ draft, formDirty: true, dirty: true }))).toEqual({
      reselect: false,
      rescue: null,
    });
    expect(afterUndo(sampleBase(), open())).toEqual({ reselect: true, rescue: null });
    expect(afterUndo(onlyGama(), open())).toEqual({ reselect: true, rescue: null });
  });
});

it("desfazer volta exatamente ao estado de antes, mesmo com outra cópia guardada depois", () => {
  const storage = memory(),
    before = raw(storage);
  const point = undoPoint(removeWorkspaceMonth(storage, "alfa", GENERAL, DEC), before)!;
  // Outra janela exclui um cliente e desfaz: a base volta, mas a última cópia da lista é a dela.
  base(commitWorkspace(storage, onlyGama(), "importar", point.after));
  storage.setItem(STORAGE_KEY, point.after);
  base(undoLastChange(storage, point.before, point.after));
  expect(raw(storage)).toBe(before);
  expect(loadWorkspace(storage).status).toBe("ready");
});
