import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MonthlyRecord } from "../domain/record";
import { YearEvolution } from "./YearEvolution";

const TODAY = { year: 2026, month: 12, day: 14 };
const year = (value: number, revenueCents: number, to = 12): MonthlyRecord[] =>
  Array.from({ length: to }, (_, i) => ({
    year: value,
    month: i + 1,
    pairsSold: 100,
    revenueCents,
    adsSpendCents: 20_000,
  }));
const render = (records: MonthlyRecord[], stores = new Map<number, number>(), lastYear = 2026) =>
  renderToStaticMarkup(createElement(YearEvolution, { records, lastYear, today: TODAY, stores }));
const text = (page: string) => page.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const rows = (page: string) =>
  [...page.split("<tbody>")[1]!.matchAll(/<tr.*?<\/tr>/g)].map(match => text(match[0]).trim());

describe("evolução anual", () => {
  it("só aparece com mais de um ano lançado", () => {
    expect(render(year(2026, 1_000_000, 11))).toBe("");
    expect(render([...year(2026, 1_000_000, 11), ...year(2025, 1_000_000)], undefined, 2025)).toBe("");
  });

  it("anos completos: totais, variação e razões saindo das somas", () => {
    const [now, before, ...rest] = rows(render([...year(2025, 1_200_000), ...year(2024, 1_000_000)]));
    // 12 × R$ 12.000 = 144.000; 1.200 pares; ticket 120,00; Ads 2.400 = 1,7% e R$ 2,00 por par.
    expect(now).toBe("2025 ano completo R$ 144.000,00 +20,0% 1.200 0,0% R$ 120,00 +20,0% R$ 2.400,00 1,7% R$ 2,00");
    expect(before).toBe("2024 ano completo R$ 120.000,00 1.200 R$ 100,00 R$ 2.400,00 2,0% R$ 2,00");
    expect(rest).toEqual([]);
  });

  it("ano incompleto ganha a linha do mesmo período do ano anterior, que é a base da variação", () => {
    const [now, same, before] = rows(render([...year(2026, 1_100_000, 11), ...year(2025, 1_000_000)]));
    expect(now).toMatch(/^2026 Jan a Nov R\$ 121\.000,00 \+10,0%/);
    expect(same).toMatch(/^Mesmo período de 2025 Jan a Nov R\$ 110\.000,00 1\.100/);
    expect(before).toMatch(/^2025 ano completo R\$ 120\.000,00/);
  });

  it("quando só parte do ano tem par, mostra os dois lados do trecho comparado e deixa o total sem variação", () => {
    const december = { year: 2024, month: 12, pairsSold: 80, revenueCents: 800_000, adsSpendCents: 5_000 };
    const [now, sameNow, before, ...rest] = rows(render([...year(2025, 1_000_000), december]));
    expect(now).toMatch(/^2025 ano completo R\$ 120\.000,00 1\.200 R\$ 100,00 R\$/);
    // Dez/2025 R$ 10.000 contra Dez/2024 R$ 8.000 = +25,0%.
    expect(sameNow).toMatch(/^Mesmo período de 2025 Dez R\$ 10\.000,00 \+25,0% 100 \+25,0%/);
    // 2024 só tem dezembro: a própria linha do ano já é a base, sem repetir.
    expect(before).toMatch(/^2024 Dez R\$ 8\.000,00 80 /);
    expect(rest).toEqual([]);
  });

  it("avisa quando o número de lojas muda de um ano para o outro", () => {
    const records = [...year(2026, 1_100_000, 11), ...year(2025, 1_000_000)];
    expect(
      text(
        render(
          records,
          new Map([
            [2026, 5],
            [2025, 2],
          ]),
        ),
      ),
    ).toContain("2025 tem 2 lojas lançadas e 2026 tem 5");
    expect(
      text(
        render(
          records,
          new Map([
            [2026, 5],
            [2025, 5],
          ]),
        ),
      ),
    ).not.toContain("lojas lançadas");
  });
});
