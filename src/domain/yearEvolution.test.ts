import { describe, expect, it } from "vitest";
import type { MonthlyRecord } from "./record";
import type { Ratio } from "./ratio";
import { monthSpans, yearEvolution } from "./yearEvolution";

const TODAY = { year: 2026, month: 12, day: 14 };
const row = (
  year: number,
  month: number,
  pairsSold: number,
  revenueCents: number,
  adsSpendCents: number,
  throughDay?: number,
): MonthlyRecord => ({ year, month, pairsSold, revenueCents, adsSpendCents, ...(throughDay ? { throughDay } : {}) });
const full = (year: number, pairs: number, ticket: number, ads: number) =>
  Array.from({ length: 12 }, (_, i) => row(year, i + 1, pairs, pairs * ticket, ads));
const number = (value: Ratio) => Number(value.num) / Number(value.den);

describe("evolução anual", () => {
  it("compara dois anos completos pelos totais, com o ticket saindo das somas", () => {
    // 2025: 1.200 pares e R$ 120.000. 2024: 6 meses de 100 pares a R$ 50 e 6 de 50 pares a R$ 120 = 900 pares e R$ 66.000.
    const uneven = Array.from({ length: 12 }, (_, i) =>
      i < 6 ? row(2024, i + 1, 100, 500_000, 10_000) : row(2024, i + 1, 50, 600_000, 10_000),
    );
    const [now, before] = yearEvolution([...full(2025, 100, 10_000, 20_000), ...uneven], 2025, TODAY);
    expect([now!.year, before!.year]).toEqual([2025, 2024]);
    expect(now!.complete).toBe(true);
    expect([now!.totals.revenue, now!.totals.pairs, now!.totals.ads].map(number)).toEqual([12_000_000, 1_200, 240_000]);
    expect(now!.versus).toMatchObject({ year: 2024, previousWhole: true, estimate: false });
    // Faturamento 120.000 ÷ 66.000 = +81,8%; pares 1.200 ÷ 900 = +33,3%.
    expect(now!.versus!.changes.revenue).toEqual({ available: true, tenthsOfPercent: 818n });
    expect(now!.versus!.changes.pairs).toEqual({ available: true, tenthsOfPercent: 333n });
    // Ticket 100,00 contra 66.000 ÷ 900 = 73,33: +36,4%. A média simples dos meses daria 85,00 e +17,6%.
    expect(now!.versus!.changes.ticket).toEqual({ available: true, tenthsOfPercent: 364n });
    expect(before!.versus).toBeNull();
  });

  it("ano em andamento compara só o mesmo período, com o mês parcial nos mesmos dias", () => {
    const current = [
      ...Array.from({ length: 11 }, (_, i) => row(2026, i + 1, 110, 1_100_000, 22_000)),
      row(2026, 12, 50, 500_000, 10_000, 10),
    ];
    const [now] = yearEvolution([...current, ...full(2025, 100, 10_000, 20_000)], 2026, TODAY);
    expect(now).toMatchObject({ complete: false, inProgress: true });
    expect(now!.versus).toMatchObject({
      previousWhole: false,
      estimate: true,
      months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    });
    // 2025 até o mesmo ponto: 11 meses de R$ 10.000 mais 10/31 de R$ 10.000.
    expect(number(now!.versus!.before.revenue)).toBeCloseTo(11_000_000 + (1_000_000 * 10) / 31, 6);
    // 126.000 ÷ 113.225,81 = +11,3%.
    expect(now!.versus!.changes.revenue).toEqual({ available: true, tenthsOfPercent: 113n });
  });

  it("sem os mesmos meses no ano anterior, compara só os que existem nos dois", () => {
    const [now] = yearEvolution([...full(2025, 100, 10_000, 20_000), row(2024, 12, 80, 800_000, 5_000)], 2025, TODAY);
    expect(now!.versus).toMatchObject({ months: [12], previousWhole: true, estimate: false });
    expect(number(now!.versus!.current.revenue)).toBe(1_000_000);
    expect(now!.versus!.changes.revenue).toEqual({ available: true, tenthsOfPercent: 250n });
  });

  it("não inventa ano: sem mês em comum fica sem variação, e anos sem lançamento não aparecem", () => {
    const rows = yearEvolution(
      [row(2026, 1, 10, 100_000, 0), row(2025, 12, 10, 100_000, 0), row(2023, 5, 10, 100_000, 0)],
      2026,
      TODAY,
    );
    expect(rows.map(r => r.year)).toEqual([2026, 2025, 2023]);
    expect(rows.map(r => r.versus)).toEqual([null, null, null]);
    expect(
      yearEvolution([row(2026, 1, 10, 100_000, 0), row(2025, 12, 10, 100_000, 0)], 2025, TODAY).map(r => r.year),
    ).toEqual([2025]);
  });

  it("ano anterior zerado não vira percentual infinito", () => {
    const [now] = yearEvolution([row(2026, 1, 10, 100_000, 0), row(2025, 1, 0, 0, 0)], 2026, TODAY);
    expect(now!.versus!.changes.revenue).toEqual({ available: false, reason: "previousZero" });
    expect(now!.versus!.changes.ticket.available).toBe(false);
  });

  it("escreve os meses em intervalos", () => {
    expect(monthSpans([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])).toBe("Jan a Nov");
    expect(monthSpans([1, 2, 5, 7, 8, 9])).toBe("Jan, Fev, Mai e Jul a Set");
    expect(monthSpans([12])).toBe("Dez");
  });
});
