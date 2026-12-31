// Dados inventados para os testes da planilha.
const at = "2026-11-17T18:00:00.000Z";

module.exports = P => ({
  /** Quatro clientes com sete linhas de Live cada um. */
  clients: ["Teste A", "Teste B", "Teste C", "Teste D"].map((name, i) => ({
    id: `cliente-${i}`,
    name,
    live: Array.from({ length: 7 }, (_, j) => ({
      id: `teste-${i}-${j}`,
      worksheetSourceId: "new",
      draft: { ...P.createDraft("live"), name: `Modelo ${j}`, pairs: "1", price: "100", cost: "40" },
      updatedAt: at,
    })),
    marketplace: [],
  })),
  /** Preço 100, comissão 10%, imposto 5%, taxa fixa 2 e custo de 20 a 57: o lucro cai R$ 1 por linha. */
  prices: Array.from({ length: 38 }, (_, i) => ({
    mode: i < 7 ? "live" : "marketplace",
    profit: 6300 - 100 * i,
    draft: {
      ...P.createDraft(i < 7 ? "live" : "marketplace", true),
      name: `Exemplo ${i}`,
      pairs: "1",
      channel: i < 7 ? "TikTok Live" : "Shopee",
      preset: i < 7 ? "tiktok-live" : "shopee",
      cost: String(20 + i),
      price: "100",
      commission: "10",
      fixed: "2",
      tax: "5",
      affiliate: "0",
      ads: "0",
      shipping: "0",
    },
  })),
});
