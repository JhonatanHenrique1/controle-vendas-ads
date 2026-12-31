import { comparePeriods, type Period } from "./period";

/** Mês lançado mais recente, ou `null` sem lançamentos. */
export function latestPeriod(records: readonly Period[]): Period | null {
  const latest = records.reduce<Period | null>(
    (best, item) => (best && comparePeriods(best, item) >= 0 ? best : item),
    null,
  );
  return latest && { year: latest.year, month: latest.month };
}

/** Em que mês uma consulta anual abre: o pedido, ou o mais recente se aquele ano não tiver lançamentos. */
export function openingPeriod(records: readonly Period[], wanted: Period): Period {
  return records.some(item => item.year === wanted.year) ? wanted : (latestPeriod(records) ?? wanted);
}
