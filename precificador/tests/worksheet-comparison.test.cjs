const { test } = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/js/domain.js");
require("../src/js/kit.js");
const W = require("../src/js/worksheet-rules.js");
const Screen = require("../src/js/worksheet.js");

const quote = (id, preset, overrides = {}) => {
  const channel = W.CHANNELS.find(c => c.id === preset);
  return {
    id,
    updatedAt: "2026-12-18T12:00:00Z",
    draft: {
      ...P.createDraft(channel.mode, true),
      name: "Modelo fictício",
      pairs: "2",
      cost: "40",
      price: "100",
      commission: "10",
      tax: "5",
      fixed: "5",
      shipping: "0",
      channel: channel.channel,
      preset,
      ...overrides,
    },
  };
};
function catalog() {
  const live = quote("modelo-a", "tiktok-live");
  const shop = { ...quote("copiado", "shopee", { price: "110" }), productId: "modelo-a" };
  const wrongKit = { ...quote("outro-kit", "shein", { pairs: "3" }), productId: "modelo-a" };
  const legacy = quote("legado", "mercado-livre", { price: "93" });
  return { live: [live], marketplace: [shop, wrongKit, legacy] };
}

test("compara o mesmo modelo e kit usando o motor de cálculo em cada canal", () => {
  const client = catalog();
  const comparison = W.compareChannels(client, "copiado");
  assert.deepEqual(
    comparison.columns.map(row => row.item.id),
    ["modelo-a", "copiado"],
  );
  for (const row of comparison.columns) assert.deepEqual(row.result, P.calculate(row.item.draft, row.mode));
  assert.deepEqual(
    comparison.candidates.map(row => row.item.id),
    ["legado"],
  );
});

test("vínculo manual preserva os preços e rejeita outro kit ou canal já vinculado", () => {
  const client = catalog();
  const before = JSON.stringify(client.marketplace.map(item => item.draft));
  assert.equal(W.linkChannelRow(client, "modelo-a", "outro-kit"), false);
  assert.equal(W.linkChannelRow(client, "copiado", "legado"), true);
  assert.equal(W.linkChannelRow(client, "modelo-a", "legado"), false);
  assert.deepEqual(
    W.compareChannels(client, "legado").columns.map(row => row.item.id),
    ["modelo-a", "copiado", "legado"],
  );
  assert.equal(JSON.stringify(client.marketplace.map(item => item.draft)), before);
});

test("ordena lucro e margem separadamente, mantendo linhas incompletas no fim", () => {
  const a = quote("a", "shopee", { price: "200", cost: "100" });
  const b = quote("b", "shopee", { price: "100", cost: "20" });
  const c = quote("c", "shopee", { price: "" });
  const rows = [c, a, b].map(item => ({ item, draft: item.draft, mode: "marketplace" }));
  const ids = order => W.orderPricingRows(rows, order).map(row => row.item.id);
  assert.deepEqual(ids("profit-desc"), ["a", "b", "c"]);
  assert.deepEqual(ids("margin-desc"), ["b", "a", "c"]);
  assert.deepEqual(ids("margin-asc"), ["a", "b", "c"]);
  assert.deepEqual(ids("original"), ["c", "a", "b"]);
});

// Destaques da janela "Comparar canais": o sinal do melhor valor decide o rótulo e o tom.
const plain = text => text.replaceAll("\u00a0", " ");
const sale = (price, profit) => ({ valid: true, base: price, price, profit, margin: (profit * 100) / price });
const missing = { valid: false, base: null, price: null, profit: null, margin: null };
const marks = results => W.comparisonHighlights(results);
const gain = { profit: { tone: "gain", label: "Maior lucro" }, margin: { tone: "gain", label: "Maior margem" } };
const loss = {
  profit: { tone: "loss", label: "Menor prejuízo" },
  margin: { tone: "loss", label: "Margem menos negativa" },
};
const even = { profit: { tone: "even", label: "No equilíbrio" }, margin: { tone: "even", label: "No equilíbrio" } };
const none = { profit: null, margin: null };

test("dois prejuízos: o menor não é anunciado como lucro", () => {
  assert.deepEqual(marks([sale(11990, -307), sale(11990, -1627)]), [loss, none]);
  assert.deepEqual(marks([sale(11990, -1627), sale(11990, -307)]), [none, loss]);
});

test("prejuízos empatados continuam empatados", () => {
  assert.deepEqual(marks([sale(11990, -307), sale(11990, -307)]), [loss, loss]);
});

test("zero ao lado de prejuízo fica no equilíbrio, sem tom de lucro", () => {
  assert.deepEqual(marks([sale(10000, 0), sale(10000, -1)]), [even, none]);
  assert.deepEqual(marks([sale(10000, 0), sale(8000, 0)]), [even, even]);
});

test("lucro ao lado de prejuízo e dois lucros mantêm os rótulos atuais", () => {
  assert.deepEqual(marks([sale(8990, 2993), sale(8990, -500)]), [gain, none]);
  assert.deepEqual(marks([sale(8990, 2993), sale(8990, 2003)]), [gain, none]);
  assert.deepEqual(marks([sale(8990, 2003), sale(8990, 2003)]), [gain, gain]);
  // Um centavo já é lucro; o zero ao lado não recebe destaque.
  assert.deepEqual(marks([sale(10000, 1), sale(10000, 0)]), [gain, none]);
});

test("dado ausente não vale zero e não ganha de ninguém", () => {
  // Com um só valor válido não há disputa: nem o prejuízo nem o lucro viram "melhor".
  assert.deepEqual(marks([sale(11990, -307), missing]), [none, null]);
  assert.deepEqual(marks([missing, sale(8990, 2993)]), [null, none]);
  // O ausente fica de fora e os outros dois são comparados entre si.
  assert.deepEqual(marks([missing, sale(11990, -1627), sale(11990, -307)]), [null, none, loss]);
  assert.deepEqual(marks([sale(10000, -1), missing, sale(10000, -2)]), [loss, null, none]);
  assert.deepEqual(marks([missing, missing]), [null, null]);
  assert.deepEqual(marks([{ ...sale(0, 0), base: 0 }, sale(11990, -307)]), [null, none]);
});

test("um único canal não recebe destaque", () => {
  assert.deepEqual(marks([sale(11990, -307)]), [none]);
  assert.deepEqual(marks([sale(8990, 2993)]), [none]);
  assert.deepEqual(marks([]), []);
});

test("o melhor lucro e a melhor margem podem estar em canais diferentes", () => {
  // Lucro: R$ 5,00 em R$ 100,00 (5%) contra R$ 4,00 em R$ 50,00 (8%).
  assert.deepEqual(marks([sale(10000, 500), sale(5000, 400)]), [
    { ...none, profit: gain.profit },
    { ...none, margin: gain.margin },
  ]);
  // Prejuízo: -R$ 4,00 em R$ 50,00 (-8%) contra -R$ 5,00 em R$ 100,00 (-5%).
  assert.deepEqual(marks([sale(5000, -400), sale(10000, -500)]), [
    { ...none, profit: loss.profit },
    { ...none, margin: loss.margin },
  ]);
  // Mesmo lucro com preços diferentes: empate no lucro, margem maior no preço menor.
  assert.deepEqual(marks([sale(10000, 500), sale(5000, 500)]), [{ ...none, profit: gain.profit }, gain]);
});

const boot = (id, preset, overrides) => {
  const channel = W.CHANNELS.find(c => c.id === preset);
  return {
    id,
    productId: "bota",
    updatedAt: "2026-12-28T12:00:00Z",
    draft: {
      ...P.createDraft(channel.mode, true),
      name: "Bota Teste Marrom",
      pairs: "1",
      cost: "95,00",
      price: "119,90",
      fixed: "4,00",
      shipping: "",
      ads: "",
      affiliate: "",
      channel: channel.channel,
      preset,
      ...overrides,
    },
  };
};
const bootLive = () => boot("bota-live", "tiktok-live", { tax: "8", commission: "6", affiliate: "6" });
const bootShop = overrides =>
  boot("bota-shopee", "shopee", { tax: "6", commission: "20", adsPercent: "5", ...overrides });
const table = (client, id) => plain(Screen.comparisonTable(W.compareChannels(client, id).columns));
const cells = html => [...html.matchAll(/<td[^>]*>.*?<\/td>/g)].map(match => match[0]);

test("a tabela da bota mantém os números e troca só a apresentação do menor prejuízo", () => {
  const html = table({ live: [bootLive()], marketplace: [bootShop()] }, "bota-shopee");
  assert.match(html, /<th scope="col">TikTok Shop Live<\/th><th scope="col">Shopee<\/th>/);
  assert.deepEqual(cells(html), [
    "<td>R$ 119,90</td>",
    "<td>R$ 119,90</td>",
    '<td class="ws-compare-best ws-compare-loss"><strong>-R$ 3,07</strong><small>Menor prejuízo</small></td>',
    '<td class="ws-compare-negative">-R$ 16,27</td>',
    '<td class="ws-compare-best ws-compare-loss"><strong>-2,6%</strong><small>Margem menos negativa</small></td>',
    '<td class="ws-compare-negative">-13,6%</td>',
  ]);
  assert.doesNotMatch(html, /ws-compare-gain|Maior/);
});

test("a tabela mantém o destaque de lucro, mostra o equilíbrio em tom neutro e o ausente como travessão", () => {
  const positive = cells(
    table(
      { live: [bootLive()], marketplace: [bootShop({ cost: "38,00", price: "89,90", productId: "bota" })] },
      "bota-live",
    ),
  );
  assert.deepEqual(positive.slice(2), [
    '<td class="ws-compare-negative">-R$ 3,07</td>',
    '<td class="ws-compare-best ws-compare-gain"><strong>R$ 20,03</strong><small>Maior lucro</small></td>',
    '<td class="ws-compare-negative">-2,6%</td>',
    '<td class="ws-compare-best ws-compare-gain"><strong>22,3%</strong><small>Maior margem</small></td>',
  ]);
  // Preço 100,00 com 5% + 10% + R$ 5,00 e custo 80,00: lucro exatamente zero.
  const zero = bootShop({ tax: "5", commission: "10", fixed: "5", adsPercent: "", price: "100", cost: "80" });
  assert.deepEqual(cells(table({ live: [bootLive()], marketplace: [zero] }, "bota-live")).slice(2), [
    '<td class="ws-compare-negative">-R$ 3,07</td>',
    '<td class="ws-compare-best ws-compare-even"><strong>R$ 0,00</strong><small>No equilíbrio</small></td>',
    '<td class="ws-compare-negative">-2,6%</td>',
    '<td class="ws-compare-best ws-compare-even"><strong>0,0%</strong><small>No equilíbrio</small></td>',
  ]);
  const blank = cells(table({ live: [bootLive()], marketplace: [bootShop({ price: "" })] }, "bota-live"));
  assert.deepEqual(blank, [
    "<td>R$ 119,90</td>",
    "<td>—</td>",
    '<td class="ws-compare-negative">-R$ 3,07</td>',
    "<td>—</td>",
    '<td class="ws-compare-negative">-2,6%</td>',
    "<td>—</td>",
  ]);
  const alone = cells(table({ live: [bootLive()], marketplace: [] }, "bota-live"));
  assert.deepEqual(alone, [
    "<td>R$ 119,90</td>",
    '<td class="ws-compare-negative">-R$ 3,07</td>',
    '<td class="ws-compare-negative">-2,6%</td>',
  ]);
});
