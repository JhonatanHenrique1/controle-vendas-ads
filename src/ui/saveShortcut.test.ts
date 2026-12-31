import { describe, expect, it } from "vitest";
import { formToSave, type SaveForm } from "./saveShortcut";

const form = (unsaved: "true" | "false" | undefined, visible = true): SaveForm => ({
  dataset: unsaved === undefined ? {} : { unsaved },
  checkVisibility: () => visible,
});

describe("Ctrl+S salva a tela que está à vista", () => {
  it("salva o formulário em uso, quando ele tem edição", () => {
    const month = form("true"),
      limit = form("true");
    expect(formToSave(limit, [month, limit])).toEqual({ kind: "save", form: limit });
  });

  it("fora de um formulário, salva o que tem edição pendente", () => {
    const clean = form("false"),
      month = form("true");
    expect(formToSave(null, [clean, month])).toEqual({ kind: "save", form: month });
  });

  it("campo sem edição não é reenviado: salva o outro que está pendente", () => {
    const clean = form("false"),
      month = form("true");
    expect(formToSave(clean, [clean, month])).toEqual({ kind: "save", form: month });
  });

  it("formulários curtos, como nome e meta, valem só quando estão em uso", () => {
    const goal = form(undefined);
    expect(formToSave(goal, [goal])).toEqual({ kind: "save", form: goal });
    expect(formToSave(null, [goal])).toEqual({ kind: "clean" });
  });

  it("edição pendente numa tela escondida é avisada, e não salva às escondidas", () => {
    expect(formToSave(null, [form("true", false)])).toEqual({ kind: "elsewhere" });
  });

  it("sem nada pendente, só diz que está tudo salvo", () => {
    expect(formToSave(null, [form("false")])).toEqual({ kind: "clean" });
  });
});
