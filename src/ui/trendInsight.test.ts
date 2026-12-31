import { describe, expect, it } from "vitest";
import type { AdsLimit } from "../domain/marketplace";
import type { MonthlyRecord } from "../domain/record";
import { trendMonths } from "../domain/trend";
import { trendInsight } from "./trendInsight";

const TODAY = { year: 2026, month: 12, day: 14 };
const row = (
  year: number,
  month: number,
  revenueCents: number,
  adsSpendCents = 10_000,
  throughDay?: number,
): MonthlyRecord => ({
  year,
  month,
  pairsSold: 100,
  revenueCents,
  adsSpendCents,
  ...(throughDay ? { throughDay } : {}),
});
const months = (year: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ year, month: from + i }));
const sentence = (
  records: MonthlyRecord[],
  periods: { year: number; month: number }[],
  options: {
    limit?: AdsLimit | null;
    lastYear?: boolean;
    stores?: (periods: readonly { year: number; month: number }[]) => number;
  } = {},
) =>
  trendInsight({
    months: trendMonths(records, periods, TODAY),
    records,
    today: TODAY,
    limit: options.limit ?? null,
    lastYear: options.lastYear,
    stores: options.stores,
  })?.replace(/\u00a0/g, " ") ?? null;

describe("frase de leitura do gráfico", () => {
  const six = [
    ...months(2026, 3, 5).map(p => row(p.year, p.month, 1_000_000)),
    row(2026, 6, 1_200_000),
    row(2026, 7, 2_000_000, 25_000),
    row(2026, 8, 1_300_000, 30_000),
  ];

  it("diz quanto cresceu contra o período anterior e onde foi o pico", () => {
    const closed = [...six.slice(0, 3), ...six.slice(3)].map((r, i) => ({ ...r, month: i + 6 }));
    // Set a Nov: 12.000 + 20.000 + 13.000 = 45.000 contra Jun a Ago: 30.000 = +50,0%.
    expect(sentence(closed, months(2026, 9, 11))).toBe(
      "Nos últimos 3 meses fechados, o faturamento cresceu +50,0% vs. o período anterior, com pico em Out/2026.",
    );
  });

  it("período antigo mostra as datas, sem dizer que são os últimos", () => {
    expect(sentence(six, months(2026, 6, 8))).toBe(
      "De Jun/2026 a Ago/2026, o faturamento cresceu +50,0% vs. o período anterior, com pico em Jul/2026.",
    );
  });

  it("com teto, conta e nomeia os meses acima", () => {
    expect(sentence(six, months(2026, 6, 8), { limit: 200 })).toMatch(
      /com pico em Jul\/2026 e 2 meses acima do teto de R\$ 2,00\/par \(Jul e Ago\)\.$/,
    );
    expect(sentence(six, months(2026, 6, 8), { limit: 250 })).toMatch(
      /e 1 mês acima do teto de R\$ 2,50\/par \(Ago\)\.$/,
    );
    expect(sentence(six, months(2026, 6, 8), { limit: 300 })).toMatch(/e nenhum mês acima do teto de R\$ 3,00\/par\.$/);
    expect(sentence(six, months(2026, 6, 8), { limit: { mode: "percent", units: 20_000 } })).toMatch(
      /e 1 mês acima do teto de 2,0% em Ads \(Ago\)\.$/,
    );
  });

  it("o mês em andamento fica fora da conta e do pico", () => {
    const closed = six.map((r, i) => ({ ...r, month: i + 6 }));
    expect(sentence([...closed, row(2026, 12, 9_000_000, 10_000, 13)], months(2026, 9, 12))).toMatch(
      /^Nos últimos 3 meses fechados, .*pico em Out\/2026\.$/,
    );
  });

  it("no ano inteiro compara com o mesmo período do ano anterior", () => {
    const rows = [
      ...months(2026, 1, 11).map(p => row(p.year, p.month, p.month === 5 ? 1_500_000 : 900_000)),
      ...months(2025, 1, 12).map(p => row(p.year, p.month, 1_000_000)),
    ];
    // 11 meses: 9.000 × 10 + 15.000 = 105.000 contra 110.000 = -4,5%.
    expect(sentence(rows, months(2026, 1, 12), { lastYear: true })).toBe(
      "De Jan/2026 a Nov/2026, o faturamento caiu 4,5% vs. o mesmo período de 2025, com pico em Mai/2026.",
    );
  });

  it("faltando meses no período anterior, estima pela média por mês; abaixo da metade, não compara", () => {
    const missingOne = six.filter(r => r.month !== 3);
    // Média: 15.000 por mês contra 10.000 por mês, com 2 de 3 meses.
    expect(sentence(missingOne, months(2026, 6, 8))).toMatch(
      /cresceu ≈ \+50,0% vs\. o período anterior \(média por mês, 2 de 3 meses\)/,
    );
    const onlyOne = six.filter(r => r.month !== 3 && r.month !== 4);
    expect(sentence(onlyOne, months(2026, 6, 8))).toBe(
      "De Jun/2026 a Ago/2026, o pico de faturamento foi em Jul/2026.",
    );
  });

  it("avisa quando o número de lojas mudou", () => {
    expect(sentence(six, months(2026, 6, 8), { stores: periods => (periods[0]!.month === 6 ? 5 : 2) })).toMatch(
      /o período anterior \(2 lojas lançadas antes, 5 agora\), com pico/,
    );
  });

  it("com menos de dois meses fechados não há frase", () => {
    expect(sentence([row(2026, 11, 1_000_000)], months(2026, 9, 11))).toBeNull();
    expect(sentence([], months(2026, 9, 11))).toBeNull();
  });
});
