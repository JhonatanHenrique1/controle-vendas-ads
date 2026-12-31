import { daysInMonth, isValidPeriod, samePeriod, type Period } from "./period";

/**
 * Totais de um mês, digitados pelo usuário. Dinheiro em centavos inteiros.
 * Indicadores derivados nunca são persistidos: são recalculados destes campos.
 */
export type MonthlyRecord = {
  readonly year: number;
  readonly month: number; // 1 a 12
  readonly pairsSold: number; // inteiro não negativo
  readonly revenueCents: number; // inteiro não negativo
  readonly adsSpendCents: number; // inteiro não negativo
  /** Totais acumulados até este dia do mês (1 a 31). Ausente: mês inteiro ou data desconhecida. */
  readonly throughDay?: number;
  /**
   * Só em consolidados calculados (nunca gravado): datas de corte dos canais somados quando não
   * são todas iguais (`null` = canal sem data). O divisor é decidido em `recordCutoff`.
   */
  readonly partCutoffs?: readonly (number | null)[];
};

/** Até 12 dígitos inteiros: R$ 999.999.999.999,99 cabe com folga em um inteiro seguro. */
export const MAX_PAIRS = 999_999_999_999;
export const MAX_CENTS = 99_999_999_999_999;

function isCount(value: unknown, max: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
}

export function isMonthlyRecord(value: unknown): value is MonthlyRecord {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    isValidPeriod({ year: candidate.year, month: candidate.month }) &&
    isCount(candidate.pairsSold, MAX_PAIRS) &&
    isCount(candidate.revenueCents, MAX_CENTS) &&
    isCount(candidate.adsSpendCents, MAX_CENTS) &&
    (candidate.throughDay === undefined ||
      (Number.isSafeInteger(candidate.throughDay) &&
        (candidate.throughDay as number) >= 1 &&
        (candidate.throughDay as number) <= daysInMonth(candidate as unknown as Period)))
  );
}

export function recordPeriod(record: MonthlyRecord): Period {
  return { year: record.year, month: record.month };
}

export function findRecord(records: readonly MonthlyRecord[], period: Period): MonthlyRecord | null {
  return records.find(record => samePeriod(record, period)) ?? null;
}

export function sameRecordValues(a: MonthlyRecord, b: MonthlyRecord): boolean {
  return (
    samePeriod(a, b) &&
    a.pairsSold === b.pairsSold &&
    a.revenueCents === b.revenueCents &&
    a.adsSpendCents === b.adsSpendCents &&
    a.throughDay === b.throughDay
  );
}
