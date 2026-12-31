import { describe, expect, it } from "vitest";
import { limitKey } from "../domain/marketplace";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { describeDifferences, workspaceDifferences } from "./differences";

const base = sampleBase();
const without = (month: number) => ({
  ...base,
  records: base.records.filter(r => !(r.year === 2026 && r.month === month)),
});

describe("diferenças entre a base aberta e uma cópia", () => {
  it("a mesma base em outra ordem não tem diferença", () => {
    const shuffled = { ...base, records: [...base.records].reverse(), clients: [...base.clients].reverse() };
    expect(workspaceDifferences(base, shuffled)).toEqual({
      onlyOpen: 0,
      onlyCopy: 0,
      changed: 0,
      others: [],
      examples: [],
    });
  });

  it("conta o que só existe na base aberta, que seria apagado ao restaurar", () => {
    const result = workspaceDifferences(base, without(12));
    expect(result).toMatchObject({ onlyOpen: 5, onlyCopy: 0, changed: 0 });
    expect(result.examples).toHaveLength(3);
    expect(result.examples[0]).toBe("dezembro de 2026 em Loja Alfa, Shopee (só na base aberta)");
  });

  it("mostra primeiro o que só a cópia tem, como um mês perdido em uma queda", () => {
    const changed = {
      ...without(11),
      records: without(11).records.map((r, i) => (i === 0 ? { ...r, pairsSold: r.pairsSold + 1 } : r)),
    };
    const result = workspaceDifferences(changed, base);
    expect(result).toMatchObject({ onlyOpen: 0, onlyCopy: 6, changed: 1 });
    expect(result.examples[0]).toContain("novembro de 2026");
    expect(result.examples[0]).toContain("só na cópia");
  });

  it("data de corte, diário, teto e nome diferentes também contam", () => {
    const copy = {
      ...base,
      clients: base.clients.map(c => (c.id === "beta" ? { ...c, name: "Outro nome" } : c)),
      marketplaces: [
        ...base.marketplaces,
        { id: "novo", clientId: "alfa", name: "Amazon", kind: "marketplace" as const },
      ],
      records: base.records.map(r => (r.marketplaceId === "alfa-0" && r.throughDay ? { ...r, throughDay: 5 } : r)),
      dailyRecords: base.dailyRecords.slice(1),
      limits: { ...base.limits, [limitKey("alfa", TODAY)]: 1 },
    };
    const result = workspaceDifferences(base, copy);
    expect(result).toMatchObject({ onlyOpen: 1, onlyCopy: 0, changed: 1 });
    expect(result.others).toEqual([
      "cliente Loja Beta & Filhos (com outro nome na cópia)",
      "marketplace Amazon de Loja Alfa (só na cópia)",
      "1 teto de Ads diferente",
    ]);
  });

  it("escreve o resumo em uma frase e avisa o que a restauração apaga", () => {
    expect(describeDifferences({ onlyOpen: 0, onlyCopy: 1, changed: 2, others: [], examples: ["a", "b", "c"] })).toBe(
      "1 lançamento só na cópia e 2 com valores diferentes. Exemplos: a; b; c.",
    );
    expect(
      describeDifferences({
        onlyOpen: 5,
        onlyCopy: 0,
        changed: 0,
        others: ["1 teto de Ads diferente"],
        examples: ["a"],
      }),
    ).toBe("5 lançamentos só na base aberta. Também muda: 1 teto de Ads diferente. Exemplo: a.");
    expect(
      describeDifferences({ onlyOpen: 0, onlyCopy: 0, changed: 0, others: ["cliente X (só na cópia)"], examples: [] }),
    ).toBe("Os lançamentos são iguais. Muda: cliente X (só na cópia).");
  });
});
