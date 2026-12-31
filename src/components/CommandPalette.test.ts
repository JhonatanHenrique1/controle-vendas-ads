import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { buildCommands } from "../ui/commands";
import { CommandPalette } from "./CommandPalette";

const nothing = vi.fn();
const commands = buildCommands(
  {
    clients: [{ id: "alfa", name: "Loja Alfa" }],
    activeClientId: "alfa",
    theme: "dark",
    canExport: true,
    canImport: true,
  },
  {
    go: nothing,
    openClient: nothing,
    openPricing: nothing,
    quickEntry: nothing,
    weekly: nothing,
    changeTheme: nothing,
    exportBackup: nothing,
    importBackup: nothing,
    pricingBackup: nothing,
  },
);

it("a lista é lida como opções de um campo de busca, com a primeira já escolhida", () => {
  const html = renderToStaticMarkup(createElement(CommandPalette, { commands, onClose: nothing }));
  expect(html).toContain('role="combobox"');
  expect(html).toContain('aria-activedescendant="paleta-area-inicio"');
  expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  expect(html.match(/role="option"/g)).toHaveLength(commands.length);
  for (const group of ["Ir para", "Clientes", "Ações"]) expect(html.split(`>${group}</p>`)).toHaveLength(2);
});
