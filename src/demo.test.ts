import { afterEach, describe, expect, it } from "vitest";
import { DEMO_START, fillExamples, fixClock } from "./demo";
import { STORAGE_KEY } from "./storage/base";
import { loadWorkspace } from "./storage/workspace";
import { PRICING_KEY } from "./ui/pricingSamples";

function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const RealDate = Date;
afterEach(() => {
  globalThis.Date = RealDate;
});

describe("demonstração no navegador", () => {
  it("abre com os exemplos, que são lidos como uma base normal", () => {
    const storage = memory();
    fillExamples(storage);
    const load = loadWorkspace(storage);
    expect(load.status === "ready" && load.base.clients.map(client => client.name)).toEqual(["Loja Alfa", "Loja Beta"]);
    expect(JSON.parse(storage.getItem(PRICING_KEY)!).clients).toHaveLength(2);
  });

  it("não troca o que a pessoa já mudou", () => {
    const storage = memory();
    storage.setItem(STORAGE_KEY, "minha base");
    storage.setItem(PRICING_KEY, "meus preços");
    fillExamples(storage);
    expect(storage.getItem(STORAGE_KEY)).toBe("minha base");
    expect(storage.getItem(PRICING_KEY)).toBe("meus preços");
  });

  it("começa em 31/12/2026 e mantém as outras datas como são", () => {
    fixClock(DEMO_START);
    expect(new Date().getFullYear()).toBe(2026);
    expect(new Date().getMonth()).toBe(11);
    expect(new Date().getDate()).toBe(31);
    expect(Math.abs(Date.now() - DEMO_START.getTime())).toBeLessThan(5000);
    expect(new Date(2025, 0, 2).getFullYear()).toBe(2025);
    expect(new Date() instanceof Date).toBe(true);
  });
});
