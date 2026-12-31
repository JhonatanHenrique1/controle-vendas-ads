import { describe, expect, it } from "vitest";
import { reportFileName, slug } from "./fileName";

describe("nome dos arquivos de relatório", () => {
  it("tira acentos, espaços e sinais", () => {
    expect(slug("Calçados São João & Cia.")).toBe("calcados-sao-joao-cia");
    expect(slug("  TikTok Shop  ")).toBe("tiktok-shop");
  });

  it("nome sem letra nem número vira um texto fixo", () => {
    for (const text of ["", "   ", "***", "—", "漢字"]) expect(slug(text)).toBe("loja");
  });

  it("limita o tamanho e só usa o que o Windows aceita", () => {
    const forbidden = `a<b>c:d"e/f\\g|h?i*j\u0000k\tl.`;
    const name = reportFileName({
      kind: "week",
      client: forbidden.repeat(40),
      scope: forbidden.repeat(40),
      period: "2026-12-14",
    });
    expect(name).toMatch(/^[a-z0-9-]+\.pdf$/);
    expect(name.length).toBeLessThan(200);
  });

  it("separa lojas e visão geral na mesma semana", () => {
    const name = (scope: string | null) =>
      reportFileName({ kind: "week", client: "Calçados Açaí", scope, period: "2026-12-14" });
    expect(name(null)).toBe("relatorio-semanal-calcados-acai-geral-2026-12-14.pdf");
    expect(name("Shopee")).toBe("relatorio-semanal-calcados-acai-shopee-2026-12-14.pdf");
    expect(new Set([null, "Shopee", "TikTok Shop"].map(name)).size).toBe(3);
  });

  it("mantém os nomes do relatório mensal e do anual", () => {
    expect(reportFileName({ kind: "month", client: "Loja Alfa", scope: null, period: "2026-12" })).toBe(
      "relatorio-loja-alfa-geral-2026-12.pdf",
    );
    expect(reportFileName({ kind: "year", client: "Loja Alfa", scope: "Mercado Livre", period: "2026" })).toBe(
      "relatorio-anual-loja-alfa-mercado-livre-2026.pdf",
    );
  });
});
