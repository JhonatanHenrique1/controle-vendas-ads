/** As quatro abas do sistema e, em uma linha, para que serve cada uma. */
export type Area = "inicio" | "vendas" | "consolidado" | "precificador";

export const AREAS: readonly { readonly id: Area; readonly label: string; readonly role: string }[] = [
  { id: "inicio", label: "Início", role: "Como cada cliente está no mês e o que ainda falta lançar." },
  { id: "vendas", label: "Vendas e Ads", role: "Lance e acompanhe o mês de um cliente, por marketplace." },
  { id: "consolidado", label: "Consolidado", role: "Some e compare lojas e clientes no período que você escolher." },
  { id: "precificador", label: "Precificador", role: "Calcule preço, margem e lucro de cada produto, por canal." },
];

export const isArea = (value: unknown): value is Area => AREAS.some(area => area.id === value);
export const areaRole = (id: Area): string => AREAS.find(area => area.id === id)!.role;
