import type { ClipboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { canonicalField } from "../domain/monthDraft";
import { pasteColumn, pastedColumn } from "./pasteColumn";

const screens = import.meta.glob("../components/{BudgetPlanner,DailyWeekRow,MonthForm,SplitMonth}.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("células de uma coluna coladas num campo só", () => {
  it.each([
    ["150\r\n200\r\n", "150\t200"],
    ["150\n200\n300\n", "150\t200\t300"],
    ["150\r200", "150\t200"],
    [" 150 \r\n\r\n 200 ", "150\t200"],
    ["R$ 1.250,00\r\n300,00", "R$ 1.250,00\t300,00"],
  ])("%j mantém os números separados", (pasted, text) => {
    expect(pastedColumn("", 0, 0, pasted)).toBe(text);
  });

  it.each(["150", "150 200", "81250\r\n", "\r\n81.250,00\r\n", "R$\n81.250,00", "150\t200"])(
    "%j fica com a colagem normal",
    pasted => {
      expect(pastedColumn("", 0, 0, pasted)).toBeNull();
    },
  );

  it("troca só o trecho selecionado", () => {
    expect(pastedColumn("999", 0, 3, "150\n200")).toBe("150\t200");
    expect(pastedColumn("7", 1, 1, "150\n200")).toBe("7150\t200");
  });

  it("uma célula vazia no começo ou no fim não junta o número com o que já estava no campo", () => {
    expect(pastedColumn("150", 3, 3, "\r\n200\r\n")).toBe("150\t200");
    expect(pastedColumn("200", 0, 0, "150\r\n\r\n")).toBe("150\t200");
  });

  it("o campo avisa que há mais de um número, em vez de ler 150.200", () => {
    for (const field of ["pairs", "revenue", "ads"] as const)
      expect(canonicalField(field, pastedColumn("", 0, 0, "150\r\n200")!)).toEqual({
        error: "Há mais de um número neste campo. Deixe só um valor.",
      });
  });
});

describe("colagem nos campos", () => {
  function paste(text: string) {
    const change = vi.fn(),
      preventDefault = vi.fn();
    pasteColumn(change)({
      currentTarget: { value: "9", selectionStart: 0, selectionEnd: 1 },
      clipboardData: { getData: () => text },
      preventDefault,
    } as unknown as ClipboardEvent<HTMLInputElement>);
    return { change, preventDefault };
  }

  it("entrega o texto novo à mesma função da digitação e cancela a colagem do navegador", () => {
    const { change, preventDefault } = paste("150\n200");
    expect(change.mock.calls).toEqual([["150\t200"]]);
    expect(preventDefault).toHaveBeenCalledOnce();
  });

  it("não interfere nas outras colagens", () => {
    const { change, preventDefault } = paste("81.250,00\r\n");
    expect(change).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("todos os campos de número digitado usam a mesma colagem", () => {
    expect(Object.keys(screens)).toHaveLength(4);
    for (const [file, source] of Object.entries(screens))
      expect(source.match(/onPaste=\{pasteColumn\(/g)?.length, file).toBe(source.match(/inputMode=/g)!.length);
  });
});
