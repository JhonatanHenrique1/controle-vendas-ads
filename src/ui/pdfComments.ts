const key = "controle.pdf-comentarios.v1";
export const COMMENT_LIMIT = 1200;
const defaults = [
  {
    name: "Campanha de data dupla",
    text: "A campanha de data dupla concentrou parte das vendas do mês. Vamos acompanhar o resultado da próxima campanha.",
  },
  {
    name: "Ajuste de orçamento de Ads",
    text: "Ajustamos o orçamento de Ads e vamos acompanhar o gasto por par e o retorno no próximo mês.",
  },
  {
    name: "Aumento do ticket",
    text: "O ticket médio por par aumentou no período. Vamos acompanhar se essa tendência se mantém.",
  },
];
export type PdfComment = { name: string; text: string };
export function readPdfComments(storage: Pick<Storage, "getItem">): PdfComment[] {
  try {
    const raw = storage.getItem(key);
    if (raw === null) return defaults;
    const value: unknown = JSON.parse(raw);
    if (Array.isArray(value))
      return value.filter(
        (entry): entry is PdfComment =>
          entry &&
          typeof entry.name === "string" &&
          entry.name.trim() &&
          entry.name.length <= 60 &&
          typeof entry.text === "string" &&
          entry.text.trim() &&
          entry.text.length <= COMMENT_LIMIT,
      );
  } catch {
    /* A biblioteca padrão fica disponível. */
  }
  return defaults;
}

export function writePdfComments(storage: Pick<Storage, "setItem">, templates: PdfComment[]) {
  try {
    storage.setItem(key, JSON.stringify(templates));
    return true;
  } catch {
    return false;
  }
}
