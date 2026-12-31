import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Workspace } from "../domain/marketplace";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { dayToOpen, editsDatePart } from "./WeekDayField";
import { weeklyClient, WeeklyScreen } from "./WeeklyScreen";

describe("campo de data da semana", () => {
  it("data pela metade, vazia ou fora do limite não abre semana nenhuma", () => {
    // "15/12/2026" digitado por partes: o campo passa por dia 1 e pelos anos 2, 20 e 202.
    for (const text of [null, "", "0002-12-15", "0020-12-15", "0202-12-15", "2026-02-31", "2201-01-01"])
      expect(dayToOpen(text, "2026-12-14")).toBeNull();
    expect(dayToOpen("2026-12-15", "2026-12-14")).toBe("2026-12-15");
    expect(dayToOpen("2026-12-14", "2026-12-14")).toBeNull();
  });

  it("distingue a digitação da escolha pelo calendário", () => {
    for (const key of ["0", "9", "Backspace", "Delete", "ArrowUp", "ArrowDown"])
      expect(editsDatePart(key, false)).toBe(true);
    // Estas abrem o calendário, confirmam, colam ou só andam entre as partes.
    for (const key of ["F4", "Enter", " ", "Tab", "ArrowLeft", "v"]) expect(editsDatePart(key, false)).toBe(false);
    expect(editsDatePart("ArrowDown", true)).toBe(false);
  });
});

describe("cliente da semana que saiu da base", () => {
  const nothing = () => {};
  const open = (base: Workspace, initialClientId: string) =>
    renderToStaticMarkup(
      createElement(WeeklyScreen, {
        base,
        initialClientId,
        today: TODAY,
        onClose: nothing,
        onDirty: nothing,
        onSave: () => ({ ok: false as const, reason: "" }),
        onDelete: async () => ({ ok: false as const, reason: "" }),
      }),
    );
  it("sem rascunho, mostra um cliente que existe", () => {
    const shown = open(sampleBase(), "gama");
    expect(shown).toContain("Controle semanal de Loja Alfa");
    expect(shown).not.toContain("não está mais na base");
  });
  it("com rascunho fica no mesmo; sem ele, prefere o aberto na tela mensal", () => {
    const { clients } = sampleBase();
    expect(weeklyClient(clients, "gama", "beta", true)).toBe("gama");
    expect(weeklyClient(clients, "gama", "beta", false)).toBe("beta");
    expect(weeklyClient(clients, "alfa", "beta", false)).toBe("alfa");
    expect(weeklyClient(clients, "gama", "gama", false)).toBe("alfa");
  });
  it("sem cliente nenhum, não culpa outra janela", () => {
    const shown = open(
      { ...sampleBase(), clients: [], marketplaces: [], records: [], dailyRecords: [], limits: {} },
      "gama",
    );
    expect(shown).toContain("Este cliente não está mais na base");
    expect(shown).not.toContain("outra janela");
  });
});

describe("textos da semana", () => {
  const nothing = () => {};
  const screen = (days: string[]) => {
    const base = sampleBase();
    base.dailyRecords = base.dailyRecords.filter(row => days.includes(row.date) && row.marketplaceId === "alfa-0");
    return renderToStaticMarkup(
      createElement(WeeklyScreen, {
        base,
        initialClientId: "alfa",
        today: TODAY,
        onClose: nothing,
        onDirty: nothing,
        onSave: () => ({ ok: false as const, reason: "" }),
        onDelete: async () => ({ ok: false as const, reason: "" }),
      }),
    );
  };
  it("singular e plural sem parênteses", () => {
    const one = screen(["2026-12-07", "2026-12-14"]);
    for (const text of [
      "1 registro em comum (1 dia)",
      "1 dia comparável",
      "1 marketplace informado",
      "em 1 marketplace comparável da",
      "em 1 dia registrado.",
    ])
      expect(one).toContain(text);
    const none = screen(["2026-12-14"]);
    for (const text of ["0 registros em comum (0 dias)", "0 dias comparáveis"]) expect(none).toContain(text);
    expect(one + none).not.toMatch(/\((?:s|is)\)/);
  });
});
