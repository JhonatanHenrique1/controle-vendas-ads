import { describe, expect, it, vi } from "vitest";
import { buildCommands, findCommands, shortcutOf, type CommandHandlers } from "./commands";

const handlers = (): CommandHandlers => ({
  go: vi.fn(),
  openClient: vi.fn(),
  openPricing: vi.fn(),
  quickEntry: vi.fn(),
  weekly: vi.fn(),
  changeTheme: vi.fn(),
  exportBackup: vi.fn(),
  importBackup: vi.fn(),
  pricingBackup: vi.fn(),
});
const clients = [
  { id: "alfa", name: "Loja Alfa" },
  { id: "beta", name: "Calçados São João" },
];
const build = (on = handlers(), more = {}) =>
  buildCommands({ clients, activeClientId: "alfa", theme: "dark", canExport: true, canImport: true, ...more }, on);
const labels = (query: string) => findCommands(build(), query).map(command => command.label);

describe("paleta de comandos", () => {
  it("sem busca mostra áreas, clientes e ações, sem repetir um atalho por cliente", () => {
    const all = labels("");
    expect(all.slice(0, 4)).toEqual(["Início", "Vendas e Ads", "Consolidado", "Precificador"]);
    expect(all).toEqual(
      expect.arrayContaining([
        "Loja Alfa",
        "Calçados São João",
        "Lançamento rápido de Loja Alfa",
        "Controle semanal",
        "Usar tema claro",
        "Exportar backup",
        "Importar backup",
      ]),
    );
    expect(all).not.toContain("Lançamento rápido de Calçados São João");
  });

  it("busca sem acento, por palavras em qualquer ordem", () => {
    expect(labels("sao joao")[0]).toBe("Calçados São João");
    expect(labels("joao rapido")).toEqual(["Lançamento rápido de Calçados São João"]);
    expect(labels("precos beta")).toEqual([]);
    expect(labels("precos alfa")).toEqual(["Preços de Loja Alfa"]);
    expect(labels("nada disso")).toEqual([]);
  });

  it("quem começa pelo que foi digitado vem primeiro", () => {
    expect(labels("lo")[0]).toBe("Loja Alfa");
    expect(labels("pre")[0]).toBe("Precificador");
  });

  it("cada comando chama a ação certa", () => {
    const on = handlers();
    const run = (query: string) => findCommands(build(on), query)[0]!.run();
    run("consolidado");
    expect(on.go).toHaveBeenCalledWith("consolidado");
    run("sao joao");
    expect(on.openClient).toHaveBeenCalledWith("beta");
    run("rapido alfa");
    expect(on.quickEntry).toHaveBeenCalledWith("alfa");
    run("precos joao");
    expect(on.openPricing).toHaveBeenCalledWith("beta");
    run("tema");
    expect(on.changeTheme).toHaveBeenCalled();
    run("exportar");
    expect(on.exportBackup).toHaveBeenCalled();
  });

  it("o que não pode ser feito agora não aparece", () => {
    const some = buildCommands(
      { clients: [], activeClientId: null, theme: "light", canExport: false, canImport: true },
      handlers(),
    ).map(command => command.label);
    expect(some).not.toContain("Exportar backup");
    expect(some).not.toContain("Controle semanal");
    expect(some).toContain("Usar tema escuro");
  });

  it("reconhece Ctrl+K e Ctrl+S, e deixa as outras combinações em paz", () => {
    const key = (name: string, more = {}) =>
      shortcutOf({ key: name, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, ...more });
    expect(key("k")).toBe("palette");
    expect(key("K")).toBe("palette");
    expect(key("s")).toBe("save");
    expect(key("s", { shiftKey: true })).toBeNull();
    expect(key("k", { altKey: true })).toBeNull();
    expect(key("k", { ctrlKey: false })).toBeNull();
    expect(key("z")).toBeNull();
  });
});
