import { describe, expect, it } from "vitest";
import { STORAGE_KEY } from "../storage/base";
import { readTrendPreferences, saveTrendPreferences, TREND_KEY, trendPreferencesStore } from "./trendPreferences";

const storage = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

describe("preferências do gráfico", () => {
  it("sem nada salvo, abre em faturamento, com a linha escolhida pelo teto e sem média", () => {
    expect(readTrendPreferences(storage())).toEqual({ bars: "revenue", line: null, average: false, yearAgo: false });
  });

  it("volta como foi deixado, numa chave separada dos dados e do backup", () => {
    const store = storage();
    saveTrendPreferences(store, { bars: "pairs", line: "roas", average: true, yearAgo: false });
    expect(readTrendPreferences(store)).toEqual({ bars: "pairs", line: "roas", average: true, yearAgo: false });
    expect([...store.data.keys()]).toEqual([TREND_KEY]);
    expect(TREND_KEY).not.toBe(STORAGE_KEY);
  });

  it("valor desconhecido ou estragado volta ao padrão, sem quebrar a tela", () => {
    expect(readTrendPreferences(storage({ [TREND_KEY]: "{" }))).toEqual({
      bars: "revenue",
      line: null,
      average: false,
      yearAgo: false,
    });
    expect(readTrendPreferences(storage({ [TREND_KEY]: '{"bars":"lucro","line":"x","average":"sim"}' }))).toEqual({
      bars: "revenue",
      line: null,
      average: false,
      yearAgo: false,
    });
    expect(readTrendPreferences(null)).toEqual({ bars: "revenue", line: null, average: false, yearAgo: false });
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error("cheio");
      },
    };
    expect(() => saveTrendPreferences(full, { bars: "ads", line: null, average: false, yearAgo: false })).not.toThrow();
  });
});

describe("preferências divididas entre os gráficos", () => {
  it("abrir a tela não grava nada; a primeira escolha grava e avisa os dois gráficos", () => {
    const store = storage();
    const shared = trendPreferencesStore(() => store);
    const seen: string[] = [];
    const leave = shared.subscribe(() => seen.push(`mensal ${shared.get().bars}`));
    shared.subscribe(() => seen.push(`consolidado ${shared.get().bars}`));
    expect(shared.get()).toBe(shared.get());
    expect(store.data.size).toBe(0);
    shared.choose({ bars: "pairs" });
    expect(seen).toEqual(["mensal pairs", "consolidado pairs"]);
    expect(readTrendPreferences(store)).toEqual({ bars: "pairs", line: null, average: false, yearAgo: false });
    leave();
    shared.choose({ average: true });
    expect(seen).toHaveLength(3);
    expect(shared.get()).toEqual({ bars: "pairs", line: null, average: true, yearAgo: false });
  });
});
