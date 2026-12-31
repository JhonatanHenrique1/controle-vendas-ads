import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GENERAL, scopedRecords } from "../domain/marketplace";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { MonthCompare } from "./MonthCompare";

const records = scopedRecords(sampleBase(), "alfa", GENERAL);
const html = (list = records, period: { year: number; month: number } = { year: 2026, month: 11 }) =>
  renderToStaticMarkup(
    createElement(MonthCompare, { records: list, period, today: TODAY, scopeName: "Loja Alfa" }),
  ).replace(/&nbsp;|\u00a0/g, " ");

describe("comparador de meses", () => {
  it("abre no mês escolhido contra o anterior, com diagnóstico, efeitos e tabela", () => {
    const page = html();
    expect(page).toMatch(/<option value="2026-11" selected="">/);
    expect(page).toContain("Mês anterior (Out/2026)");
    expect(page).toContain("Média dos 3 meses anteriores");
    expect(page).toMatch(/class="month-compare__diagnosis" role="status">Faturamento /);
    expect(page.match(/class="month-compare__effect"/g)).toHaveLength(2);
    expect(page.match(/<tr><th scope="row">/g)).toHaveLength(6);
  });

  it("mês em andamento compara pelo ritmo diário", () => {
    const page = html(records, TODAY);
    expect(page).toContain(">Pelo ritmo diário, faturamento ");
    expect(page).toContain("≈ ");
  });

  it("com menos de dois meses lançados não aparece", () => {
    expect(html(records.slice(0, 1))).toBe("");
  });

  it("sem lançamento no mês anterior explica em vez de inventar", () => {
    const gap = records.filter(record => !(record.year === 2026 && record.month === 10));
    expect(html(gap)).toContain("Não há lançamento de Loja Alfa em Out/2026 para comparar.");
  });
});
