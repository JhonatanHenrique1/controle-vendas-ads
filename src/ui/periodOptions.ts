import { MAX_YEAR, MIN_YEAR, type Period } from "../domain/period";
import type { MonthlyRecord } from "../domain/record";

export type PeriodGroup = { readonly year: number; readonly periods: readonly Period[] };

const YEARS_BACK = 3;
const YEARS_AHEAD = 1;

/**
 * Opções do seletor: anos recentes e futuros próximos, sempre incluindo os anos
 * com registros e o período selecionado. Permite escolher meses ainda sem dados.
 */
export function buildPeriodGroups(records: readonly MonthlyRecord[], selected: Period, today: Period): PeriodGroup[] {
  const years = [
    today.year - YEARS_BACK,
    today.year + YEARS_AHEAD,
    selected.year,
    ...records.map(record => record.year),
  ];
  const first = Math.max(MIN_YEAR, Math.min(...years));
  const last = Math.min(MAX_YEAR, Math.max(...years));
  const groups: PeriodGroup[] = [];
  for (let year = last; year >= first; year -= 1) {
    groups.push({
      year,
      periods: Array.from({ length: 12 }, (_, index) => ({ year, month: index + 1 })),
    });
  }
  return groups;
}
