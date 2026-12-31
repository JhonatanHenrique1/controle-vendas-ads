import { formatAverage, formatMoney, formatMoneyRatio, formatShare } from "../domain/format";
import type { GoalProgress } from "../domain/goal";
import { count } from "./texts";

export function describeGoal({ state, missingCents, closing, perDay, daysLeft, requiredPace }: GoalProgress): string {
  const missing = `Faltam ${formatMoney(missingCents)}`;
  if (state === "reached") return "Meta alcançada.";
  if (state === "missed") return `O mês fechou ${formatMoney(missingCents)} abaixo da meta.`;
  if (closing === null) return `${missing}.`;
  const pace = `No ritmo atual, fecha em ≈ ${formatMoneyRatio(closing)}, ${state === "onTrack" ? "dentro" : "abaixo"} da meta.`;
  if (!perDay) return `${pace} ${missing}.`;
  // Atrás da meta, o valor por dia ganha a comparação com o que se vende hoje.
  const faster = state === "behind" && requiredPace ? `, ${formatAverage(requiredPace)}x o ritmo atual` : "";
  return `${pace} ${missing}: ${formatMoneyRatio(perDay)} por dia em ${count(daysLeft!, "dia", "dias")}${faster}.`;
}

/** O marcador da barra em palavras: quanto do mês os totais salvos já cobrem. */
export function describePace({ elapsed }: GoalProgress): string | null {
  return elapsed ? `${formatShare(elapsed)} do mês decorrido` : null;
}
