const assert = require("node:assert/strict");
const test = require("node:test");
const P = require("../src/js/domain.js");
require("../src/js/kit.js");
const fixture = require("./fixture.cjs")(P);
const W = require("../src/js/worksheet-rules.js");
const S = require("../src/js/storage.js");
const at = "2026-11-17T18:00:00.000Z";
const sampleStore = () => ({
  version: 1,
  activeClientId: "cliente-0",
  worksheetImports: ["carga-antiga"],
  clients: P.clone(fixture.clients),
});

test("copiar cliente preserva taxas, kits e os dois tipos de venda com IDs independentes", () => {
  const store = sampleStore();
  const source = store.clients.find(client => client.name === "Teste A");
  source.rateOverrides = { "tiktok-live": { tax: "10", affiliate: "0" } };
  source.marketplace.push({
    ...P.clone(source.live[0]),
    id: "another-channel",
    draft: { ...source.live[0].draft, preset: "tiktok-shop", channel: "TikTok Shop" },
  });
  const before = P.clone(source);
  const copied = W.duplicateClient(source, "Novo cliente", at);
  assert.equal(copied.live.length, source.live.length);
  assert.equal(copied.marketplace.length, 1);
  assert.notEqual(copied.id, source.id);
  const ids = new Set([...source.live, ...source.marketplace].map(item => item.id));
  for (const item of [...copied.live, ...copied.marketplace]) assert.ok(!ids.has(item.id));
  assert.deepEqual(copied.rateOverrides, source.rateOverrides);
  assert.ok(copied.live.every(W.included));
  copied.live[0].draft.cost = "999";
  copied.rateOverrides["tiktok-live"].tax = "0";
  assert.deepEqual(source, before);
});

test("salvar linhas altera somente os campos aprovados e rejeita conflitos e lotes inválidos", () => {
  const store = sampleStore();
  const owner = store.clients.find(client => client.name === "Teste B");
  const item = owner.live[0];
  const before = P.clone(store);
  const entry = { id: item.id, originalHash: W.signature(item), values: { price: "89,90", coupon: "20" } };
  const saved = W.prepare(store, owner.id, [entry], at);
  assert.equal(saved.ok, true);
  assert.equal(saved.store.clients.find(client => client.id === owner.id).live[0].draft.price, "89,90");
  assert.deepEqual(store, before);
  assert.equal(W.prepare(store, owner.id, [{ ...entry, values: { price: "abc" } }]).ok, false);
  assert.equal(W.prepare(store, owner.id, [{ ...entry, originalHash: "desatualizado" }]).ok, false);
  const raw = S.buildBackup(saved.store, at, {});
  const imported = S.parseBackup(raw);
  assert.equal(imported.ok, true, imported.error);
  assert.deepEqual(imported.store.worksheetImports, saved.store.worksheetImports);
});

test("cupom, pagador e lucro por par usam a engine existente e erro não vira lucro zero", () => {
  const draft = {
    ...P.createDraft("live"),
    name: "Kit 3",
    pairs: "3",
    cost: "54",
    price: "89,90",
    coupon: "20",
    couponType: "percent",
    couponFunded: false,
  };
  const check = W.validate(draft);
  assert.equal(check.valid, true);
  assert.equal(check.result.customerPrice, 7192);
  assert.deepEqual(check.result, P.calculate(draft, "live"));
  assert.notEqual(check.result.profit, W.validate({ ...draft, couponFunded: true }).result.profit);
  assert.equal(P.perPair(check.result, draft).pairs, 3);
  assert.equal(W.validate({ ...draft, price: "" }).valid, false);
  assert.equal(W.validate({ ...draft, name: "  " }).valid, false);
  assert.equal(W.validate({ ...draft, pairs: "0" }).valid, false);
});

test("a planilha salva linhas de marketplace na lista Marketplace, com frete, e rejeita linha inválida", () => {
  const owner = { id: "c1", name: "Cliente", live: [], marketplace: [] };
  const store = { version: 1, activeClientId: "c1", clients: [owner] };
  const base = {
    ...P.createDraft("marketplace", true),
    channel: "Shopee",
    preset: "shopee",
    pairs: "1",
    commission: "20",
    fixed: "4,5",
    tax: "10",
    affiliate: "0",
    ads: "0",
    shipping: "5,00",
  };
  const entry = {
    id: "novo",
    mode: "marketplace",
    originalHash: null,
    base,
    values: { name: "Tênis Shopee", cost: "27,00", price: "80,00" },
  };
  const saved = W.prepare(store, "c1", [entry], at);
  assert.equal(saved.ok, true);
  assert.equal(saved.store.clients[0].live.length, 0);
  assert.equal(saved.store.clients[0].marketplace.length, 1);
  assert.equal(saved.store.clients[0].marketplace[0].worksheetSourceId, undefined);
  const r = P.calculate(saved.store.clients[0].marketplace[0].draft, "marketplace");
  assert.equal(r.shipping, 500);
  assert.equal(r.commission, 1600);
  assert.equal(r.tax, 800);
  assert.equal(r.profit, 8000 - 1600 - 450 - 800 - 500 - 2700);
  assert.equal(W.prepare(store, "c1", [{ ...entry, values: { name: "Sem preço", cost: "27,00" } }], at).ok, false);
  assert.equal(owner.marketplace.length, 0);
});

test("afiliado só vale para o TikTok Shop entre os marketplaces", () => {
  assert.equal(P.usesAffiliate({ channel: "TikTok Shop" }, "marketplace"), true);
  assert.equal(P.usesAffiliate({ channel: "Shopee" }, "marketplace"), false);
  assert.equal(P.usesAffiliate({ channel: "TikTok Live" }, "live"), true);
});

test("o lucro de cada linha confere com a conta feita à mão", () => {
  for (const { mode, draft, profit } of fixture.prices) {
    const check = W.validate(draft, mode);
    assert.equal(check.valid, true, draft.name);
    assert.equal(check.result.profit, profit, draft.name);
  }
});
