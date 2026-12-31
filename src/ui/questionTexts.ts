import { count, safetyPlace } from "./texts";

/** Trechos comuns às perguntas que removem ou trocam dados. */
export const safetyNote = () => `Uma cópia é guardada ${safetyPlace()} antes.`;
export const discardNote = (dirty: boolean) => (dirty ? " Alterações não salvas serão descartadas." : "");

/** A pergunta antes de mover. Mover reabre a tela, então o que não foi salvo precisa ser avisado. */
export function moveLegacyDescription(months: number, target: string, dirty: boolean): string {
  const moved = `${count(months, "mês sai", "meses saem")} dos lançamentos anteriores e ${months === 1 ? "passa" : "passam"} a ser de ${target}`;
  return `${moved}, com os mesmos pares, faturamento e Ads. ${safetyNote()}${discardNote(dirty)}`;
}
