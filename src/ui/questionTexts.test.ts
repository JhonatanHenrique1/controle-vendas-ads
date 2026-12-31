import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moveLegacyDescription } from "./questionTexts";
import { RecoveredDraftNote } from "../components/RecoveredDraftNote";

describe("avisos sobre valores não salvos", () => {
  it("mover os lançamentos anteriores avisa quando algo digitado será descartado", () => {
    const clean = moveLegacyDescription(2, "Shopee", false),
      dirty = moveLegacyDescription(2, "Shopee", true);
    expect(clean).toMatch(/^2 meses saem .* passam a ser de Shopee, .*Uma cópia é guardada neste navegador antes\.$/);
    expect(dirty).toBe(`${clean} Alterações não salvas serão descartadas.`);
    expect(moveLegacyDescription(1, "Shopee", false)).toContain("1 mês sai dos lançamentos anteriores e passa a ser");
  });
  it("o rascunho recuperado não culpa outra janela", () => {
    const note = renderToStaticMarkup(
      createElement(RecoveredDraftNote, { draft: { pairs: "1234", revenue: "", ads: "" }, onDismiss: () => {} }),
    );
    expect(note).toContain("não está mais na base");
    expect(note).toContain("Baixar rascunho");
    expect(note).not.toContain("outra janela");
  });
});
