import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AppToasts } from "./AppToasts";

const render = (toast: Parameters<typeof AppToasts>[0]["toast"]) =>
  renderToStaticMarkup(createElement(AppToasts, { toast, onDismiss: () => {} }));

it("sem aviso, as duas regiões ficam na página e vazias", () => {
  // A faixa do aviso só aparece na região que tem conteúdo (.app-toast:not(:empty)).
  expect(render(null)).toBe(
    '<div class="app-toast" role="alert" aria-atomic="true"></div><div class="app-toast" role="status" aria-atomic="true"></div>',
  );
});

it("o aviso comum entra na região de status com Desfazer e Fechar", () => {
  const html = render({ id: 1, kind: "success", text: "Mês excluído.", action: { label: "Desfazer", run: () => {} } });
  expect(html).toContain('<div class="app-toast" role="alert" aria-atomic="true"></div>');
  expect(html).toMatch(
    /role="status" aria-atomic="true"><p class="notice notice--success">Mês excluído\.<button[^>]*>Desfazer<\/button><button[^>]*aria-label="Fechar aviso"[^>]*>Fechar<\/button><\/p><\/div>$/,
  );
});

it("o erro entra na região de alerta e a de status fica vazia", () => {
  const html = render({ id: 2, kind: "error", text: "Não foi possível ler esse arquivo." });
  expect(html).toMatch(
    /role="alert" aria-atomic="true"><p class="notice notice--error">Não foi possível ler esse arquivo\.<button/,
  );
  expect(html).toContain('<div class="app-toast" role="status" aria-atomic="true"></div>');
});
