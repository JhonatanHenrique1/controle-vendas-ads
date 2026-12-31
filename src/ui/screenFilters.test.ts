import { describe, expect, it } from "vitest";
import { sampleBase } from "../testing/sampleBase";
import { readHomeSort, readStoreFilters, saveHomeSort, saveStoreFilters, STORE_DEFAULTS } from "./screenFilters";

const memory = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};
const base = sampleBase();
const stores = base.marketplaces.filter(market => market.kind === "marketplace").map(market => market.id);

describe("filtros lembrados entre uma abertura e outra", () => {
  it("a ordem do Início volta como estava; valor desconhecido usa a ordem de cadastro", () => {
    const storage = memory();
    expect(readHomeSort(storage)).toBe("registered");
    saveHomeSort(storage, "revenue");
    expect(readHomeSort(storage)).toBe("revenue");
    storage.data.set([...storage.data.keys()][0]!, "por-cor");
    expect(readHomeSort(storage)).toBe("registered");
  });

  it("o Consolidado volta com intervalo, meses fechados e lojas", () => {
    const storage = memory();
    saveStoreFilters(storage, { mode: "six", closedOnly: false, selection: new Set(["alfa-0", "beta-1"]) }, stores);
    expect(readStoreFilters(storage, stores)).toEqual({
      mode: "six",
      closedOnly: false,
      selection: new Set(["alfa-0", "beta-1"]),
    });
  });

  it("todas as lojas marcadas continua valendo para uma loja cadastrada depois", () => {
    const storage = memory();
    saveStoreFilters(storage, { mode: "month", closedOnly: true, selection: new Set(stores) }, stores);
    expect(readStoreFilters(storage, [...stores, "nova"]).selection).toBeNull();
  });

  it("loja excluída sai da seleção; sem nenhuma conhecida, valem todas", () => {
    const storage = memory();
    saveStoreFilters(storage, { mode: "year", closedOnly: true, selection: new Set(["alfa-0", "sumiu"]) }, stores);
    expect(readStoreFilters(storage, stores).selection).toEqual(new Set(["alfa-0"]));
    expect(readStoreFilters(storage, ["outra"]).selection).toBeNull();
  });

  it("nenhuma loja marcada não é lembrado: a próxima abertura mostra todas", () => {
    const storage = memory();
    saveStoreFilters(storage, { mode: "month", closedOnly: true, selection: new Set() }, stores);
    expect(readStoreFilters(storage, stores).selection).toBeNull();
  });

  it("conteúdo quebrado ou armazenamento bloqueado abre no padrão", () => {
    const storage = memory();
    saveStoreFilters(storage, { mode: "six", closedOnly: false, selection: null }, stores);
    storage.data.set([...storage.data.keys()][0]!, '{"mode":"seculo","closedOnly":1,"selection":"x"}');
    expect(readStoreFilters(storage, stores)).toEqual(STORE_DEFAULTS);
    const blocked = {
      getItem: () => {
        throw Error("bloqueado");
      },
      setItem: () => {
        throw Error("bloqueado");
      },
    };
    expect(readStoreFilters(blocked, stores)).toEqual(STORE_DEFAULTS);
    expect(() => {
      saveHomeSort(blocked, "drop");
      saveStoreFilters(blocked, STORE_DEFAULTS, stores);
    }).not.toThrow();
  });
});
