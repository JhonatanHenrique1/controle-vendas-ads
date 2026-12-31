import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GENERAL, limitKey, type AdsLimit } from "../domain/marketplace";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { BudgetPlanner, parseLimit, parsePercentLimit } from "./BudgetPlanner";

const base = sampleBase();
const screen = (marketId: string, limits: Record<string, AdsLimit>) =>
  renderToStaticMarkup(
    createElement(BudgetPlanner, {
      base: { ...base, limits },
      clientId: "alfa",
      marketId,
      period: TODAY,
      today: TODAY,
      onLimit: () => true,
    }),
  );
const client = limitKey("alfa", TODAY, GENERAL),
  market = limitKey("alfa", TODAY, "alfa-0");

describe("teto de Ads por par", () => {
  it("campo vazio remove o teto que existe ali e pede um valor quando não há o que remover", () => {
    expect(parseLimit("  ", true)).toEqual({ ok: true, cents: null });
    expect(parseLimit("", false)).toEqual({ ok: false });
    expect(parseLimit("5,00", true)).toEqual({ ok: true, cents: 500 });
    expect(parseLimit("0", false)).toEqual({ ok: true, cents: 0 });
    expect(parseLimit("abc", true)).toEqual({ ok: false });
  });

  it("a Visão geral oferece remover o padrão só quando ele existe", () => {
    expect(screen(GENERAL, { [client]: 500 })).toContain("Remover teto");
    expect(screen(GENERAL, {})).not.toContain("Remover teto");
  });

  it("um marketplace com teto próprio volta ao padrão, ou fica sem teto se não há padrão", () => {
    expect(screen("alfa-0", { [client]: 500, [market]: 700 })).toContain("Usar padrão");
    const alone = screen("alfa-0", { [market]: 700 });
    expect(alone).toContain("Remover teto");
    expect(alone).not.toContain("Usar padrão");
    expect(screen("alfa-0", { [client]: 500 })).not.toContain("budget-reset");
  });

  it("no último dia do mês não escreve 1 dias restantes", () => {
    const at = (day: number) =>
      renderToStaticMarkup(
        createElement(BudgetPlanner, {
          base: { ...base, limits: { [client]: 500 } },
          clientId: "alfa",
          marketId: "alfa-0",
          period: TODAY,
          today: { ...TODAY, day },
          onLimit: () => true,
        }),
      );
    expect(at(30)).toMatch(/\/dia nos 2 dias restantes/);
    expect(at(31)).toMatch(/R\$\s[\d.,]+ no último dia/);
    expect(at(31)).not.toContain("1 dias");
  });

  it("sem nenhum teto, o marketplace não diz que usa um padrão que não existe", () => {
    expect(screen("alfa-0", {})).toContain("Nenhum teto definido neste mês.");
  });
});

it("aceita quatro casas percentuais exatas e rejeita valores ambíguos ou fora da faixa", () => {
  expect(parsePercentLimit("2,1255%")).toEqual({ mode: "percent", units: 21255 });
  expect(parsePercentLimit("100")).toEqual({ mode: "percent", units: 1_000_000 });
  for (const bad of ["-1", "100,0001", "5,55555", "2.000,55", "1e2", ""]) expect(parsePercentLimit(bad)).toBeNull();
});

it("mostra consumo para percentual e explica gasto acima de um teto zero", () => {
  expect(screen("alfa-0", { [client]: { mode: "percent", units: 50_000 } })).toMatch(/<progress[^>]*id="teto-consumo"/);
  expect(screen("alfa-0", { [market]: { mode: "percent", units: 0 } })).toContain("Gasto acima do teto de R$ 0,00");
});

describe("semáforo do consumo do teto", () => {
  it("verde abaixo de 80%, amarelo de 80% até o teto, vermelho acima", async () => {
    const { consumptionTone } = await import("./BudgetPlanner");
    expect(consumptionTone({ num: 79n, den: 100n }, false)).toBe("within");
    expect(consumptionTone({ num: 80n, den: 100n }, false)).toBe("near");
    expect(consumptionTone({ num: 100n, den: 100n }, false)).toBe("near");
    expect(consumptionTone({ num: 101n, den: 100n }, true)).toBe("over");
    // Sem teto calculável não há o que sinalizar.
    expect(consumptionTone(null, false)).toBe("within");
  });
});
