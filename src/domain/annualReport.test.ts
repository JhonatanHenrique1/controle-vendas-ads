import { describe, expect, it } from "vitest";
import {
  ANNUAL_ITEMS,
  annualProblem,
  annualVisibleItems,
  tickAll,
  annualIndicators,
  EVERYTHING,
  parseAnnualOptions,
  readAnnualOptions,
  saveAnnualOptions,
  setAnnualItem,
} from "./annualReport";
import { REPORT_INDICATORS } from "./performanceReport";

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("escolha do que entra no relatório anual", () => {
  it("começa com tudo marcado e oferece os nove indicadores do relatório", () => {
    expect(Object.values(EVERYTHING).every(Boolean)).toBe(true);
    expect(annualIndicators(EVERYTHING)).toEqual(REPORT_INDICATORS.map(item => item.id));
    expect(new Set(ANNUAL_ITEMS).size).toBe(ANNUAL_ITEMS.length);
  });

  it("desmarcar Ads por par tira só esse indicador e mantém a ordem dos outros", () => {
    const options = setAnnualItem(EVERYTHING, "adsPerPair", false);
    expect(annualIndicators(options)).toEqual([
      "revenue",
      "pairs",
      "ticketPerPair",
      "ads",
      "roas",
      "revenuePerDay",
      "avgPerDay",
      "adsPerDay",
    ]);
    expect(EVERYTHING.adsPerPair).toBe(true);
  });

  it("lembra a escolha na próxima abertura", () => {
    const storage = memory();
    expect(saveAnnualOptions(storage, setAnnualItem(EVERYTHING, "adsPerPair", false))).toBe(true);
    const read = readAnnualOptions(storage);
    expect(read.adsPerPair).toBe(false);
    expect(read.revenue).toBe(true);
    // A chave não pode mudar entre versões: a escolha guardada se perderia.
    expect(storage.data.get("controle-vendas-ads:relatorio-anual")).toContain('"adsPerPair":false');
  });

  it("marcar tudo liga só os itens que estão na tela", () => {
    expect(annualVisibleItems(true)).toEqual(ANNUAL_ITEMS);
    expect(annualVisibleItems(false)).not.toContain("markets");
    const hidden = setAnnualItem(setAnnualItem(EVERYTHING, "markets", false), "adsPerPair", false);
    expect(tickAll(hidden, true)).toEqual(EVERYTHING);
    expect(tickAll(hidden, false)).toEqual(setAnnualItem(EVERYTHING, "markets", false));
  });

  it("valor salvo ilegível, incompleto ou desconhecido volta para tudo marcado", () => {
    for (const raw of [null, "", "{", "[]", "null", "7", '"texto"', '{"adsPerPair":"não"}', '{"outro":false}']) {
      expect(parseAnnualOptions(raw), String(raw)).toEqual(EVERYTHING);
    }
    expect(parseAnnualOptions('{"ads":false,"outro":false}')).toEqual({ ...EVERYTHING, ads: false });
  });

  it("armazenamento ausente ou bloqueado não impede o relatório", () => {
    const blocked = {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("cheio");
      },
    };
    expect(readAnnualOptions(null)).toEqual(EVERYTHING);
    expect(readAnnualOptions(blocked)).toEqual(EVERYTHING);
    expect(saveAnnualOptions(null, EVERYTHING)).toBe(false);
    expect(saveAnnualOptions(blocked, EVERYTHING)).toBe(false);
  });

  it("avisa quando a escolha deixaria o relatório vazio", () => {
    const without = (ids: readonly (typeof ANNUAL_ITEMS)[number][]) =>
      ids.reduce((options, id) => setAnnualItem(options, id, false), EVERYTHING);
    expect(annualProblem(EVERYTHING, true)).toBeNull();
    expect(annualProblem(without(REPORT_INDICATORS.map(item => item.id)), true)).toContain("indicador");
    expect(annualProblem(without(["cards", "chart", "months", "markets"]), true)).toContain("parte");
    // Os nomes do aviso são os mesmos das caixas da janela.
    expect(annualProblem(without(["cards", "chart", "months", "markets"]), true)).toContain("totais do ano");
    // Em um marketplace só não existe a parte "por marketplace": ela não conta como conteúdo.
    expect(annualProblem(without(["cards", "chart", "months"]), true)).toBeNull();
    expect(annualProblem(without(["cards", "chart", "months"]), false)).toContain("parte");
  });
});
