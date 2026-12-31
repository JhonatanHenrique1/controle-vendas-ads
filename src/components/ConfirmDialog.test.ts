import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";

const render = (extra: Partial<Parameters<typeof ConfirmDialog>[0]>) =>
  renderToStaticMarkup(
    createElement(ConfirmDialog, {
      open: true,
      title: "Confira antes de salvar",
      description: "O faturamento parece alto.",
      cancelLabel: "Voltar e corrigir",
      confirmLabel: "Está certo, salvar",
      onCancel: () => {},
      onConfirm: () => {},
      ...extra,
    }),
  );

it("na pergunta de conferência, voltar é o botão principal e salvar leva o destaque de atenção", () => {
  const html = render({ caution: true });
  expect(html).toMatch(/<button type="button" class="btn-primary dialog-safe">Voltar e corrigir<\/button>/);
  expect(html).toMatch(/<button type="button" class="btn-caution">Está certo, salvar<\/button>/);
});

it("as outras perguntas continuam com os dois botões neutros", () => {
  const html = render({});
  expect(html).toMatch(/<button type="button" class="btn-secondary">Voltar e corrigir<\/button>/);
  expect(html).toMatch(/<button type="button" class="btn-secondary">Está certo, salvar<\/button>/);
});

it("a ação que apaga continua em vermelho", () => {
  expect(render({ danger: true })).toMatch(/<button type="button" class="btn-danger">Está certo, salvar<\/button>/);
});
