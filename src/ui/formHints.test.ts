import { describe, expect, it } from "vitest";
import { inProgressHint } from "./formHints";

const october = { year: 2026, month: 10 };

describe("dica do mês em andamento no formulário", () => {
  it("pede os totais até ontem, com a data", () => {
    expect(inProgressHint(october, { year: 2026, month: 10, day: 27 })).toBe(
      "Mês em andamento: informe os acumulados do dia 1 até a data de corte (padrão: ontem, 26/10).",
    );
    expect(inProgressHint(october, { year: 2026, month: 10, day: 2 })).toBe(
      "Mês em andamento: informe os acumulados do dia 1 até a data de corte (padrão: ontem, 01/10).",
    );
  });

  it("não aparece em meses encerrados, futuros nem no dia 1º", () => {
    expect(inProgressHint({ year: 2026, month: 9 }, { year: 2026, month: 10, day: 27 })).toBeNull();
    expect(inProgressHint({ year: 2026, month: 11 }, { year: 2026, month: 10, day: 27 })).toBeNull();
    expect(inProgressHint(october, { year: 2026, month: 10, day: 1 })).toBeNull();
  });
});
