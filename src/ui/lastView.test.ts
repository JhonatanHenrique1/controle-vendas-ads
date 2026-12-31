import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../storage/workspaceFormat";
import { sampleBase } from "../testing/sampleBase";
import { readLastView, saveLastView } from "./lastView";

const KEY = "controle-vendas-ads-ultima-visao";
const memory = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};
const base = sampleBase(),
  first = { clientId: base.clients[0]!.id, marketId: "geral" };

describe("última visão aberta", () => {
  it("volta ao cliente e marketplace de antes", () => {
    const storage = memory();
    saveLastView(storage, { clientId: "beta", marketId: "beta-1" });
    expect(readLastView(storage, base)).toEqual({ clientId: "beta", marketId: "beta-1" });
  });

  it("marketplace excluído ou de outro cliente cai na Visão geral; cliente excluído, no primeiro", () => {
    const storage = memory();
    saveLastView(storage, { clientId: "beta", marketId: "alfa-0" });
    expect(readLastView(storage, base)).toEqual({ clientId: "beta", marketId: "geral" });
    saveLastView(storage, { clientId: "sumiu", marketId: "geral" });
    expect(readLastView(storage, base)).toEqual(first);
  });

  it("conteúdo quebrado, armazenamento bloqueado ou base vazia não impedem a abertura", () => {
    const storage = memory();
    storage.data.set(KEY, "{x");
    expect(readLastView(storage, base)).toEqual(first);
    expect(readLastView(null, emptyWorkspace())).toEqual({ clientId: null, marketId: "geral" });
    const blocked = {
      getItem: () => {
        throw Error("bloqueado");
      },
      setItem: () => {
        throw Error("bloqueado");
      },
    };
    expect(readLastView(blocked, base)).toEqual(first);
    expect(() => saveLastView(blocked, first)).not.toThrow();
  });
});
