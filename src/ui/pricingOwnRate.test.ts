// @ts-expect-error -- o projeto não tem @types/node
import { readFileSync } from "node:fs";
// @ts-expect-error -- o projeto não tem @types/node
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";

const context = createContext({ localStorage: { getItem: () => null } });
for (const file of ["domain", "kit", "worksheet-rules"])
  runInContext(readFileSync(new URL(`../../precificador/src/js/${file}.js`, import.meta.url), "utf8"), context);
const { ownRates: rawOwnRates } = runInContext("PricingRules", context);
// Os valores em reais vêm com espaço não separável depois do R$.
const ownRates = (...args: unknown[]) => JSON.parse(JSON.stringify(rawOwnRates(...args)).replace(/\u00a0/g, " "));
const preset = { channel: "Mercado Livre Clássico", commission: "12", fixed: "6,75", tax: "9,5", affiliate: "" };
const draft = { channel: "Mercado Livre Clássico", commission: "12", fixed: "6,75", tax: "9,5", affiliate: "" };

describe("taxa própria de cada modelo no Precificador", () => {
  it("não marca nada quando o modelo usa os padrões, mesmo escrito de outro jeito", () => {
    expect(ownRates(draft, preset, "marketplace")).toEqual([]);
    expect(ownRates({ ...draft, commission: "12,0", fixed: "6,750" }, preset, "marketplace")).toEqual([]);
  });

  it("lista cada taxa diferente do padrão, com o valor do modelo e o do padrão", () => {
    expect(ownRates({ ...draft, commission: "14", fixed: "8,15" }, preset, "marketplace")).toEqual([
      { field: "commission", label: "comissão", value: "14%", standard: "12%" },
      { field: "fixed", label: "taxa fixa", value: "R$ 8,15", standard: "R$ 6,75" },
    ]);
  });

  it("ignora afiliado onde o marketplace não tem afiliado", () => {
    expect(ownRates({ ...draft, affiliate: "5" }, preset, "marketplace")).toEqual([]);
  });
});

it("compara taxas fixas em centavos, inclusive na fronteira de meio centavo", () => {
  expect(ownRates({ ...draft, fixed: "6,754" }, preset, "marketplace")).toEqual([]);
  expect(ownRates({ ...draft, fixed: "6,755" }, preset, "marketplace")).toMatchObject([
    { field: "fixed", value: "R$ 6,76", standard: "R$ 6,75" },
  ]);
});
