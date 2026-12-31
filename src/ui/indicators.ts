import { REPORT_INDICATORS, type ReportMetricId } from "../domain/performanceReport";

const indicator = (id: ReportMetricId) => REPORT_INDICATORS.find(item => item.id === id)!;

/** Nome único de cada indicador: o mesmo no painel, nas tabelas, nos gráficos e nos relatórios. */
export const indicatorLabel = (id: ReportMetricId): string => indicator(id).label;

/** Indicadores na ordem pedida pela tela, com o nome do catálogo. */
export const indicators = <T extends ReportMetricId>(...ids: readonly T[]) =>
  ids.map(id => ({ id, label: indicator(id).label, unit: indicator(id).unit }));
