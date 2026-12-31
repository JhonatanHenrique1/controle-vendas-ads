import type { Workspace } from "./marketplace";
import { GENERAL, scopedRecords } from "./marketplace";
import { recordCutoff } from "./cutoff";
import { comparePeriods, daysInMonth, samePeriod, type CalendarDay, type Period } from "./period";
import { ratio, type Ratio } from "./ratio";
import { findRecord } from "./record";

/** Meta de faturamento do cliente no mês, em centavos. */
export const goalKey = (clientId: string, { year, month }: Period): string => JSON.stringify([clientId, year, month]);

export type GoalProgress = {
  readonly goalCents: number;
  readonly revenueCents: number;
  readonly missingCents: number;
  /** Dias do mês que os totais salvos ainda não cobrem. */
  readonly daysLeft: number | null;
  /** Fechamento se o ritmo continuar, e quanto vender por dia para chegar. */
  readonly closing: Ratio | null;
  readonly perDay: Ratio | null;
  readonly state: "reached" | "missed" | "onTrack" | "behind" | "unknown";
  /** Parte do mês já coberta pelos totais salvos: onde a barra da meta deveria estar hoje. */
  readonly elapsed: Ratio | null;
  /** No ritmo ou à frente; até 10 pontos atrás do mês decorrido; mais atrás que isso. */
  readonly pace: "ahead" | "near" | "far" | null;
  /** Quantas vezes o ritmo diário atual é preciso vender por dia para chegar à meta. */
  readonly requiredPace: Ratio | null;
};

/** Até quantos pontos percentuais atrás do mês decorrido a meta ainda está "perto do ritmo". */
export const NEAR_PACE_POINTS = 10;

export function goalProgress(
  base: Workspace,
  clientId: string,
  period: Period,
  today: CalendarDay,
): GoalProgress | null {
  const goalCents = base.goals?.[goalKey(clientId, period)];
  if (goalCents === undefined) return null;
  const record = findRecord(scopedRecords(base, clientId, GENERAL), period);
  const revenueCents = record?.revenueCents ?? 0;
  const missingCents = Math.max(0, goalCents - revenueCents);
  const cutoff = record && recordCutoff(record, today);
  const days = cutoff?.days ?? null;
  const common = { goalCents, revenueCents, missingCents, elapsed: null, pace: null, requiredPace: null };
  if (missingCents === 0) return { ...common, daysLeft: null, closing: null, perDay: null, state: "reached" };
  if (cutoff?.kind === "complete") return { ...common, daysLeft: 0, closing: null, perDay: null, state: "missed" };
  // Mês encerrado e salvo pela metade não tem projeção: falta lançar, e não vender.
  if (!samePeriod(period, today) || !days)
    return { ...common, daysLeft: null, closing: null, perDay: null, state: "unknown" };
  const total = daysInMonth(period);
  const closing = ratio(BigInt(revenueCents) * BigInt(total), days);
  const daysLeft = total - days;
  // Pontos atrás = mês decorrido − meta feita, em inteiros: goal×days − revenue×total sobre goal×total.
  const behind = BigInt(goalCents) * BigInt(days) - BigInt(revenueCents) * BigInt(total);
  return {
    ...common,
    elapsed: ratio(days, total),
    pace:
      behind <= 0n
        ? "ahead"
        : behind * 100n <= BigInt(NEAR_PACE_POINTS) * BigInt(goalCents) * BigInt(total)
          ? "near"
          : "far",
    requiredPace:
      daysLeft > 0 && revenueCents > 0
        ? ratio(BigInt(missingCents) * BigInt(days), BigInt(daysLeft) * BigInt(revenueCents))
        : null,
    daysLeft,
    closing,
    perDay: daysLeft > 0 ? ratio(missingCents, daysLeft) : null,
    state: closing.num >= BigInt(goalCents) * closing.den ? "onTrack" : "behind",
  };
}

/** Última meta de um mês anterior, sugerida ao definir a do mês. */
export function previousGoal(base: Workspace, clientId: string, period: Period): number | null {
  const earlier = Object.entries(base.goals ?? {})
    .map(([key, cents]) => {
      const [client, year, month] = JSON.parse(key) as [string, number, number];
      return { client, period: { year, month }, cents };
    })
    .filter(goal => goal.client === clientId && comparePeriods(goal.period, period) < 0)
    .sort((a, b) => comparePeriods(b.period, a.period));
  return earlier[0]?.cents ?? null;
}
