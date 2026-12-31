const PREFIX = { month: "relatorio", year: "relatorio-anual", week: "relatorio-semanal" } as const;

/** Trecho de nome de arquivo: minúsculas sem acento, números e hífens, com tamanho limitado. */
export const slug = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 70) || "loja";

type ReportFile = {
  kind: keyof typeof PREFIX;
  client: string;
  /** Nome do marketplace; `null` na visão geral. */
  scope: string | null;
  /** "2026", "2026-12" ou o primeiro dia da semana, "2026-12-14". */
  period: string;
};

/** Cliente, marketplace e período no nome: dois relatórios diferentes nunca saem com o mesmo arquivo. */
export const reportFileName = ({ kind, client, scope, period }: ReportFile): string =>
  `${PREFIX[kind]}-${slug(client)}-${scope === null ? "geral" : slug(scope)}-${period}.pdf`;
