import { previousStoreRange, type StoreRange } from "../domain/consolidated";
import { windowBounds, type WindowInfo } from "../domain/monthWindow";
import { comparePeriods, formatPeriodShort, type CalendarDay } from "../domain/period";
import { minimumMonths, windowBasis, type StoreGroup, type StoreWindows } from "./storeComparison";
import { count } from "./texts";

const span = (range: StoreRange): string | null => {
  const bounds = windowBounds(range);
  return bounds && `${formatPeriodShort(bounds.first)} a ${formatPeriodShort(bounds.last)}`;
};

/** "Set/2026 a Nov/2026 · 3 meses fechados", com os avisos do que muda a leitura dos totais. */
export function windowCaption(
  range: StoreRange,
  info: WindowInfo,
  today: CalendarDay,
): { text: string; warnings: string[] } | null {
  const bounds = windowBounds(range);
  if (!bounds || info.size < 2) return null;
  const closed = comparePeriods(bounds.last, today) < 0;
  const size =
    info.launched === 0
      ? "sem lançamentos"
      : info.launched < info.size
        ? `${count(info.launched, "mês disponível", "meses disponíveis")} de ${info.size}`
        : `${info.size} meses${closed ? " fechados" : ""}`;
  const warnings: string[] = [];
  if (info.inProgress) warnings.push(`Inclui ${formatPeriodShort(info.inProgress)}, ainda em andamento.`);
  if (info.shortCut.length === 1)
    warnings.push(`${formatPeriodShort(info.shortCut[0]!.period)} foi lançado só até o dia ${info.shortCut[0]!.day}.`);
  else if (info.shortCut.length > 1)
    warnings.push(
      `Meses lançados só em parte: ${info.shortCut.map(({ period, day }) => `${formatPeriodShort(period)} até o dia ${day}`).join(", ")}.`,
    );
  return { text: `${span(range)} · ${size}`, warnings };
}

/** Por que a variação contra o período anterior não aparece, ou como foi estimada; `null` quando compara os mesmos meses. */
export function priorPeriodNote(range: StoreRange, windows: StoreWindows): string | null {
  if (range.kind !== "months" || !(windows.common.size + windows.onlyCurrent.length)) return null;
  const before = previousStoreRange(range);
  const label = span(before);
  if (!label || !windows.common.size)
    return `Sem período anterior para comparar${label ? `: não há lançamentos de ${label}` : ""}.`;
  const size = range.months.length;
  const basis = windowBasis(windows, size);
  if (basis.kind === "same") return null;
  if (basis.kind === "none")
    return `Sem variação: ${label} tem ${basis.previous} de ${size} meses lançados, contra ${basis.current} de ${size} no período escolhido. A comparação exige pelo menos ${minimumMonths(size)} de ${size} em cada lado.`;
  return `≈ Variação ${basis.kind === "perMonth" ? "pela média por mês lançado" : "pelo ritmo diário"}: ${label} tem ${basis.previous} de ${size} meses, contra ${basis.current} de ${size} no período escolhido.`;
}

export type StoreScope = { kind: "all" } | { kind: "client"; id: string; name: string } | { kind: "custom" };

/** O que a seleção de lojas representa no seletor rápido de cliente. */
export function storeScope(groups: readonly StoreGroup[], selected: ReadonlySet<string>): StoreScope {
  const total = groups.reduce((sum, group) => sum + group.stores.length, 0);
  if (selected.size === total) return { kind: "all" };
  const only = groups.find(
    group => group.stores.length === selected.size && group.stores.every(store => selected.has(store.id)),
  );
  return only ? { kind: "client", id: only.id, name: only.name } : { kind: "custom" };
}
