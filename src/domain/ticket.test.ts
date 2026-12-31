import { describe, expect, it } from "vitest";
import { computeMetrics } from "./metrics";
import { formatMetric } from "./format";
import { ratio } from "./ratio";
import { summarizePeriods } from "./aggregate";
import { ticketFromMetrics, ticketPerPair } from "./ticket";

const today = { year: 2026, month: 11, day: 10 };
const row = (pairsSold: number, revenueCents: number, month = 10) => ({
  year: 2026,
  month,
  pairsSold,
  revenueCents,
  adsSpendCents: 100,
});

describe("ticket médio por par", () => {
  it("calcula faturamento dividido por pares e arredonda apenas na exibição", () => {
    const ticket = ticketPerPair(3, 100);
    expect(ticket).toEqual({ defined: true, value: ratio(100, 3) });
    expect(formatMetric("revenue", ticket).replaceAll("\u00a0", " ")).toBe("R$ 0,33");
  });
  it.each([
    [0, 0],
    [0, 100],
  ])("não inventa ticket sem pares: %i pares, %i centavos", (pairs, revenue) => {
    expect(ticketPerPair(pairs, revenue)).toEqual({ defined: false, reason: "noPairs" });
  });
  it("zero faturado com pares vendidos tem ticket zero", () => {
    expect(ticketPerPair(10, 0)).toEqual({ defined: true, value: ratio(0, 10) });
  });
  it("pondera o total pelos pares em vez de tirar a média dos tickets", () => {
    const summary = summarizePeriods([row(1, 1000), row(9, 18000, 9)], new Set(["2026-09", "2026-10"]), today);
    expect(ticketFromMetrics(summary.metrics)).toEqual({ defined: true, value: ratio(19000, 10) });
  });
  it("não muda o ticket quando a data de corte muda", () => {
    expect(ticketFromMetrics(computeMetrics({ ...row(50, 100000), throughDay: 2 }, today))).toEqual(
      ticketFromMetrics(computeMetrics(row(50, 100000), today)),
    );
  });
  it("preserva valores maiores que um inteiro seguro quando os totais já são BigInt", () => {
    expect(ticketPerPair(10n, 90071992547409931n)).toEqual({ defined: true, value: ratio(90071992547409931n, 10n) });
  });
  it("distingue ausência de registro de pares zerados", () => {
    expect(ticketFromMetrics(null)).toBeNull();
    expect(ticketFromMetrics(computeMetrics(row(0, 0), today))).toEqual({ defined: false, reason: "noPairs" });
  });
});
