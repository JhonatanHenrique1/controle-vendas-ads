import { expect, it } from "vitest";
import { decompose, monthSide } from "../domain/decomposition";
import type { MonthlyRecord } from "../domain/record";
import { diagnose } from "./diagnosis";

const TODAY = { year: 2026, month: 12, day: 14 };
const row = (
  month: number,
  pairsSold: number,
  revenueCents: number,
  adsSpendCents: number,
  throughDay?: number,
): MonthlyRecord => ({
  year: 2026,
  month,
  pairsSold,
  revenueCents,
  adsSpendCents,
  ...(throughDay ? { throughDay } : {}),
});
const compare = (a: MonthlyRecord, b: MonthlyRecord) =>
  diagnose(decompose(monthSide([a], a, TODAY)!, monthSide([b], b, TODAY)!)!).replace(/\u00a0/g, " ");

it("queda puxada por volume, ticket estável e Ads pior", () => {
  expect(compare(row(11, 788, 7_605_000, 394_000), row(10, 1000, 9_680_000, 438_000))).toBe(
    "Faturamento caiu -21,4%: puxado por volume (-21,2% pares), com ticket médio estável (R$ 96,51), mas a eficiência de Ads piorou (+14,2% no Ads/par).",
  );
});

it("alta puxada por ticket, com volume estável e Ads melhor", () => {
  expect(compare(row(11, 1010, 11_110_000, 404_000), row(10, 1000, 10_000_000, 440_000))).toBe(
    "Faturamento subiu +11,1%: puxado por ticket médio (+10,0%, R$ 110,00), com volume estável (+1,0% pares), e a eficiência de Ads melhorou (-9,1% no Ads/par).",
  );
});

it("tudo estável", () => {
  expect(compare(row(11, 1000, 10_050_000, 440_000), row(10, 1000, 10_000_000, 440_000))).toBe(
    "Faturamento estável (+0,5%): volume estável (0,0% pares) e ticket médio estável (R$ 100,50), com eficiência de Ads estável (0,0% no Ads/par).",
  );
});

it("volume e ticket andando juntos", () => {
  expect(compare(row(11, 1200, 13_200_000, 528_000), row(10, 1000, 10_000_000, 440_000))).toBe(
    "Faturamento subiu +32,0%: puxado por volume (+20,0% pares); o ticket médio subiu +10,0% (R$ 110,00), com eficiência de Ads estável (0,0% no Ads/par).",
  );
});

it("mês parcial avisa que compara o ritmo diário; mês sem venda não fala de ticket nem de Ads", () => {
  expect(compare(row(12, 100, 1_000_000, 44_000, 10), row(11, 300, 3_000_000, 132_000))).toMatch(
    /^Pelo ritmo diário, faturamento estável \(0,0%\): /,
  );
  expect(compare(row(11, 0, 0, 0), row(10, 1000, 10_000_000, 440_000))).toBe(
    "Faturamento caiu -100,0%: puxado por volume (-100,0% pares).",
  );
});
