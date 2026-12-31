import { REPORT_INDICATORS, type ReportMetricId } from "./performanceReport";

/** Partes do relatório anual que podem ser ligadas ou desligadas. */
const ANNUAL_COMPARISONS = ["vsMonth", "vsYear"] as const;
const ANNUAL_SECTIONS = ["cards", "chart", "months", "markets", "notes"] as const;
export type AnnualItem = ReportMetricId | (typeof ANNUAL_COMPARISONS)[number] | (typeof ANNUAL_SECTIONS)[number];
export const ANNUAL_ITEMS: readonly AnnualItem[] = [
  ...REPORT_INDICATORS.map(item => item.id),
  ...ANNUAL_COMPARISONS,
  ...ANNUAL_SECTIONS,
];
export type AnnualOptions = Readonly<Record<AnnualItem, boolean>>;

export const EVERYTHING = Object.fromEntries(ANNUAL_ITEMS.map(id => [id, true])) as AnnualOptions;

export function setAnnualItem(options: AnnualOptions, id: AnnualItem, on: boolean): AnnualOptions {
  return { ...options, [id]: on };
}

/** Itens com caixa na janela: em um marketplace só não existe a parte "Ano por marketplace". */
export function annualVisibleItems(general: boolean): AnnualItem[] {
  return ANNUAL_ITEMS.filter(id => general || id !== "markets");
}

/** "Marcar tudo": liga o que está na tela e não mexe no item que não aparece. */
export function tickAll(options: AnnualOptions, general: boolean): AnnualOptions {
  return annualVisibleItems(general).reduce((next, id) => setAnnualItem(next, id, true), options);
}

/** Indicadores marcados, na ordem do relatório. */
export function annualIndicators(options: AnnualOptions): ReportMetricId[] {
  return REPORT_INDICATORS.map(item => item.id).filter(id => options[id]);
}

/** Motivo para não gerar, ou `null`. `general` = relatório de todos os marketplaces. */
export function annualProblem(options: AnnualOptions, general: boolean): string | null {
  if (annualIndicators(options).length === 0) return "Marque pelo menos um indicador para gerar o relatório.";
  if (!options.cards && !options.chart && !options.months && !(general && options.markets))
    return "Marque pelo menos uma parte com números: totais do ano, gráfico ou tabela.";
  return null;
}

/** Só um `false` gravado desmarca: item novo, ausente ou ilegível aparece no relatório. */
export function parseAnnualOptions(raw: string | null): AnnualOptions {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (typeof saved !== "object" || saved === null) return EVERYTHING;
    return Object.fromEntries(
      ANNUAL_ITEMS.map(id => [id, (saved as Record<string, unknown>)[id] !== false]),
    ) as AnnualOptions;
  } catch {
    return EVERYTHING;
  }
}

/** Preferência de tela, separada da base: não entra no backup nem altera lançamentos. */
const STORAGE_KEY = "controle-vendas-ads:relatorio-anual";

export function readAnnualOptions(storage: Pick<Storage, "getItem"> | null): AnnualOptions {
  try {
    return parseAnnualOptions(storage?.getItem(STORAGE_KEY) ?? null);
  } catch {
    return EVERYTHING;
  }
}

/** `false` quando a escolha vale só até fechar a janela. */
export function saveAnnualOptions(storage: Pick<Storage, "setItem"> | null, options: AnnualOptions): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(options));
    return true;
  } catch {
    return false;
  }
}
