import { describe, expect, it } from "vitest";
import { rankPodium } from "./podium";
import type { MetricValue } from "./metrics";
import { ratio } from "./ratio";

const value = (num: number | bigint, den: number | bigint = 1): MetricValue => ({
  defined: true,
  value: ratio(num, den),
});
const entries = (...values: number[]) => values.map((num, id) => ({ id: String(id), value: value(num) }));

describe("pódio por métrica do mês", () => {
  it.each(["pairs", "revenue", "roas", "avgPerDay"] as const)(
    "maior %s vence, premia apenas os três primeiros sem reordenar a fonte",
    metric => {
      const source = entries(10, 40, 20, 30);
      const snapshot = source.map(entry => entry.id);
      expect([...rankPodium(metric, source)]).toEqual([
        ["1", { place: 1, tied: false }],
        ["3", { place: 2, tied: false }],
        ["2", { place: 3, tied: false }],
      ]);
      expect(source.map(entry => entry.id)).toEqual(snapshot);
    },
  );

  it("menor Ads/par vence e zero gasto com pares vendidos é elegível", () => {
    expect([...rankPodium("adsPerPair", entries(300, 0, 150, 200))]).toEqual([
      ["1", { place: 1, tied: false }],
      ["2", { place: 2, tied: false }],
      ["3", { place: 3, tied: false }],
    ]);
  });

  it("gasto isolado em Ads não define um vencedor", () => {
    expect(rankPodium("ads", entries(100, 200, 300)).size).toBe(0);
  });

  it("empates exatos compartilham a colocação e não recebem desempate arbitrário", () => {
    const podium = rankPodium("avgPerDay", [
      { id: "a", value: value(300, 30) },
      { id: "b", value: value(310, 31) },
      { id: "c", value: value(9) },
      { id: "d", value: value(8) },
    ]);
    expect([...podium]).toEqual([
      ["a", { place: 1, tied: true }],
      ["b", { place: 1, tied: true }],
      ["c", { place: 3, tied: false }],
    ]);
  });

  it("considera os valores completos mesmo quando os dois arredondam igual na tela", () => {
    const podium = rankPodium("roas", [
      { id: "a", value: value(10001, 1000) },
      { id: "b", value: value(10002, 1000) },
    ]);
    expect(podium.get("b")?.place).toBe(1);
    expect(podium.get("a")?.place).toBe(2);
  });

  it("não perde diferenças acima da precisão de Number", () => {
    const podium = rankPodium("revenue", [
      { id: "a", value: value(9007199254740992n) },
      { id: "b", value: value(9007199254740993n) },
    ]);
    expect(podium.get("b")?.place).toBe(1);
  });

  it("ausência, divisão indefinida e venda zero não ganham troféu", () => {
    const podium = rankPodium("revenue", [
      { id: "a", value: null },
      { id: "b", value: undefined },
      { id: "c", value: { defined: false, reason: "noDays" } },
      { id: "d", value: value(0) },
    ]);
    expect(podium.size).toBe(0);
  });

  it("recalcula o pódio somente entre os clientes selecionados", () => {
    const all = entries(10, 30, 20);
    expect(
      rankPodium(
        "pairs",
        all.filter(entry => entry.id !== "1"),
      ).get("2")?.place,
    ).toBe(1);
    expect(rankPodium("pairs", all.slice(0, 1)).get("0")?.place).toBe(1);
  });

  it("empate na terceira posição premia todos os terceiros", () => {
    const podium = rankPodium("pairs", entries(40, 30, 20, 20, 10));
    expect(podium.get("2")).toEqual({ place: 3, tied: true });
    expect(podium.get("3")).toEqual({ place: 3, tied: true });
    expect(podium.has("4")).toBe(false);
  });
});
