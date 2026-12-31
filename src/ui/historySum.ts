/** Escolha de "Somar meses" no histórico: ligada ou não, e os meses marcados ("2026-10"). */
export type HistorySum = { readonly enabled: boolean; readonly keys: readonly string[] };
export const NO_SUM: HistorySum = { enabled: false, keys: [] };

/** Marca todos os meses da tabela sem desmarcar os escolhidos em outro marketplace. */
export const withAllMonths = (chosen: readonly string[], shown: readonly string[]): string[] => [
  ...new Set([...chosen, ...shown]),
];

/** "3 meses" ou, quando parte da escolha não tem lançamento aqui, "2 de 3 meses". */
export const countText = (included: number, chosen: number): string =>
  `${included === chosen ? "" : `${included} de `}${chosen} ${chosen === 1 ? "mês" : "meses"}`;

export function outsideText(outside: number): string {
  if (outside === 0) return "";
  return outside === 1
    ? "1 mês marcado não tem lançamento aqui e ficou fora do total."
    : `${outside} meses marcados não têm lançamento aqui e ficaram fora do total.`;
}
