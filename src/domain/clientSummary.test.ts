import { describe, expect, it } from "vitest";
import { clientSummary, profitLine, textToCopy, withProfitLine } from "./clientSummary";
import { goalKey } from "./goal";
import type { Workspace } from "./marketplace";

const TODAY = { year: 2026, month: 12, day: 14 };
const row = (marketplaceId: string, month: number, pairsSold: number, reais: number, ads: number) => ({
  clientId: "a",
  marketplaceId,
  year: 2026,
  month,
  pairsSold,
  revenueCents: reais * 100,
  adsSpendCents: ads * 100,
  throughDay: month === 11 ? 30 : 31,
});
const base: Workspace = {
  schemaVersion: 4,
  clients: [{ id: "a", name: "Loja" }],
  marketplaces: [
    ["s", "Shopee"],
    ["t", "TikTok Shop"],
  ].map(([id, name]) => ({ id: id!, clientId: "a", name: name!, kind: "marketplace" as const })),
  records: [
    row("s", 10, 100, 5000, 50),
    row("s", 11, 160, 8000, 80),
    row("t", 10, 50, 3000, 0),
    row("t", 11, 40, 2400, 0),
  ],
  limits: {},
  dailyRecords: [],
};
const text = (b: Workspace) => clientSummary(b, "a", { year: 2026, month: 11 }, TODAY).replaceAll(" ", " ");

describe("resumo para WhatsApp", () => {
  it("resultado, marketplaces, o que puxou e o próximo passo em aberto", () => {
    expect(text(base)).toBe(`*Loja*
Novembro 2026

Faturamento: R$ 10.400,00 (+30,0% vs outubro)
Pares vendidos: 200 (+33,3% vs outubro)
Ticket médio por par: R$ 52,00
Gasto em Ads: R$ 80,00 (0,8% do faturamento)

*Por marketplace*
- Shopee: R$ 8.000,00 (+60,0%) · Ads 1,0%
- TikTok Shop: R$ 2.400,00 (-20,0%) · Ads 0,0%

O que mais puxou a alta: Shopee.

Próximo passo: `);
  });
  it("inclui a meta quando existe", () => {
    expect(text({ ...base, goals: { [goalKey("a", { year: 2026, month: 11 })]: 1_300_000 } })).toContain(
      "Meta: R$ 13.000,00 (80,0%)",
    );
  });
  it("não mostra a variação de um marketplace que quase não vendeu no mês anterior", () => {
    const small = {
      ...base,
      records: base.records.map(r => (r.marketplaceId === "t" && r.month === 10 ? { ...r, revenueCents: 10_000 } : r)),
    };
    expect(text(small)).toContain("- TikTok Shop: R$ 2.400,00 · Ads 0,0%\n");
  });
  it("põe o diagnóstico em uma linha logo depois dos números do mês", () => {
    const withLine = clientSummary(
      base,
      "a",
      { year: 2026, month: 11 },
      TODAY,
      "Faturamento subiu +30,0%: puxado por volume.",
    ).replaceAll("\u00a0", " ");
    expect(withLine).toContain(
      "Gasto em Ads: R$ 80,00 (0,8% do faturamento)\n\nFaturamento subiu +30,0%: puxado por volume.\n\n*Por marketplace*",
    );
    expect(text(base)).not.toContain("puxado por volume");
  });
  it("o lucro estimado entra antes do próximo passo e sai sem mexer no que foi escrito", () => {
    const line = profitLine(123_456n).replaceAll("\u00a0", " ");
    expect(line).toBe("Lucro estimado: ≈ R$ 1.234,56 (referência pelos preços cadastrados)");
    const edited = "Oi\n\nPróximo passo: subir preço";
    const added = withProfitLine(edited, line, true);
    expect(added).toBe(`Oi\n\n${line}\n\nPróximo passo: subir preço`);
    expect(withProfitLine(added, line, true)).toBe(added);
    expect(withProfitLine(added, line, false)).toBe(edited);
    expect(withProfitLine("Sem a linha final", line, true)).toBe(`Sem a linha final\n\n${line}`);
  });
  it("não copia o próximo passo vazio", () => {
    expect(textToCopy("Oi\n\nPróximo passo: \n")).toBe("Oi");
    expect(textToCopy("Oi\n\nPróximo passo: subir preço")).toBe("Oi\n\nPróximo passo: subir preço");
  });
});
