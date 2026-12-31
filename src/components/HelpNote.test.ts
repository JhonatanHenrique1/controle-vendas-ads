import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { HelpNote } from "./HelpNote";

it("fechada, mostra só o botão de ajuda e guarda o texto para o leitor de tela", () => {
  const html = renderToStaticMarkup(
    createElement(HelpNote, {
      label: "Como ler as variações",
      id: "ajuda-teste",
      children: "Variação em relação ao mês anterior.",
    }),
  );
  expect(html).toContain(
    '<button type="button" class="help-toggle" aria-expanded="false" aria-controls="ajuda-teste">',
  );
  expect(html).toContain('<span class="sr-only">Como ler as variações</span>');
  // O texto continua na página (escondido) para os campos que o citam em aria-describedby.
  expect(html).toContain(
    '<p id="ajuda-teste" class="help-note__text" hidden="">Variação em relação ao mês anterior.</p>',
  );
});

it("aberta desde o início quando pedido", () => {
  const html = renderToStaticMarkup(
    createElement(HelpNote, { label: "Ajuda", id: "a", defaultOpen: true, children: "Texto." }),
  );
  expect(html).toContain('aria-expanded="true"');
  expect(html).toContain('<p id="a" class="help-note__text">Texto.</p>');
});
