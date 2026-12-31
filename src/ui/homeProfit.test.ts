import { expect, it } from "vitest";
import { estimateProfit } from "../domain/profit";
import { sampleBase } from "../testing/sampleBase";
import { clientEstimate, homeProfit } from "./homeProfit";
import type { PricingClient } from "./pricingSamples";

const DEC = { year: 2026, month: 12 };
const base = sampleBase();
const samples = [
  { channel: "Shopee", profitCents: 3000, baseCents: 10000 },
  { channel: "Mercado Livre", profitCents: 2000, baseCents: 10000 },
  { channel: "TikTok Shop", profitCents: 2500, baseCents: 10000 },
];
const alfa: PricingClient = { id: "cva:alfa", name: "Loja Alfa", samples };

it("acha os preços pelo vínculo do cliente ou pelo código padrão", () => {
  expect(clientEstimate(base, "alfa", DEC, [alfa]).estimate).toEqual(estimateProfit(base, "alfa", DEC, samples));
  expect(clientEstimate(base, "beta", DEC, [alfa])).toEqual({ source: undefined, estimate: null });
  const linked = { ...base, pricingLinks: { beta: "cva:alfa" } };
  expect(clientEstimate(linked, "beta", DEC, [alfa]).estimate).not.toBeNull();
});

it("soma o lucro dos clientes com preços e lista quem ficou de fora", () => {
  const total = homeProfit(base, DEC, [alfa])!;
  expect(total.cents).toBe(estimateProfit(base, "alfa", DEC, samples)!.cents);
  expect(total.counted).toBe(1);
  expect(total.parts).toEqual([{ name: "Loja Alfa", cents: total.cents }]);
  expect(total.missing).toEqual(["Loja Beta & Filhos"]);
});

it("sem o Precificador, ou sem nenhum cliente com preço, não há total", () => {
  expect(homeProfit(base, DEC, null)).toBeNull();
  expect(homeProfit(base, DEC, [])).toBeNull();
  expect(homeProfit(base, DEC, [{ ...alfa, id: "outro" }])).toBeNull();
});

it("cliente sem lançamento no mês não entra na lista de faltantes", () => {
  expect(
    homeProfit(base, { year: 2024, month: 12 }, [
      { ...alfa, id: "cva:beta", samples: [{ channel: "Não separado", profitCents: 1, baseCents: 10 }] },
    ])?.missing,
  ).toEqual([]);
});
