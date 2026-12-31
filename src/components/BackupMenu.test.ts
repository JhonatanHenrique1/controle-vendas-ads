import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import css from "../styles/app.css?raw";
import { BackupMenu } from "./BackupMenu";

const nothing = () => {};
const render = (props: Partial<Parameters<typeof BackupMenu>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(BackupMenu, {
      note: null,
      pricing: undefined,
      canExport: true,
      canImport: true,
      onExport: nothing,
      onImport: nothing,
      onPricing: nothing,
      ...props,
    }),
  );

describe("backup na barra do topo", () => {
  it("reúne exportar, importar e o backup do Precificador num lugar só", () => {
    const html = render();
    expect(html).toContain("Exportar backup");
    expect(html).toContain("Importar backup");
    expect(html).toContain("Backup do Precificador");
  });

  it("fica amarelo só quando algo pede atenção", () => {
    expect(render({ note: { text: "Backup automático ativo", problem: false } })).not.toContain(
      "system-backup--attention",
    );
    expect(render({ note: { text: "Último backup em 23/12/2026", problem: true } })).toContain(
      "system-backup--attention",
    );
    expect(render({ pricing: "failed" })).toMatch(/system-backup--attention.*Backup do Precificador falhou/s);
  });

  it("base ilegível não deixa exportar, mas ainda deixa importar", () => {
    expect(render({ canExport: false })).toMatch(/<button type="button" disabled="">Exportar backup/);
    expect(render({ canExport: false })).toMatch(/<button type="button">Importar backup/);
  });

  it("explica onde os dados ficam sem ocupar o cabeçalho da página", () => {
    expect(
      render({
        note: { text: "Backup automático ativo", title: "Cada alteração salva grava a cópia do dia.", problem: false },
      }),
    ).toContain("Dados salvos neste navegador. Cada alteração salva grava a cópia do dia.");
  });
});

it("cartões de indicadores ficam alinhados à esquerda", () => {
  const rule = (selector: string) => css.slice(css.indexOf(`\n${selector} {`)).split("}")[0]!;
  expect(rule(".metric")).toMatch(/justify-items: start;[\s\S]*text-align: left;/);
  for (const selector of [".metric__label", ".metric__value-group", ".metric__daily"])
    expect(rule(selector)).toContain("justify-content: flex-start;");
});
