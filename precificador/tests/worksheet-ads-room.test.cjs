const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../src/js/domain.js");
require("../src/js/kit.js");
const W = require("../src/js/worksheet-rules.js");
const P = globalThis.Pricing;

const draft = extra => ({
  name: "Tênis Teste",
  pairs: "1",
  cost: "40,00",
  price: "100,00",
  commission: "12",
  fixed: "4,00",
  tax: "6",
  ads: "5,00",
  adsPercent: "",
  shipping: "3,00",
  affiliate: "",
  ...extra,
});
const room = (extra, target = 15) => {
  const d = draft(extra);
  return W.adsRoom(P.calculate(d, "marketplace"), target, P.pairsCount(d));
};
const flat = text => text.replace(/\u00a0/g, " ");

test("Ads de equilíbrio é o lucro antes do Ads; o retorno mínimo é o preço dividido por ele", () => {
  // Preço 100: custo 40, plataforma 16, imposto 6, frete 3. Sobra 35 antes do Ads.
  const r = room();
  assert.equal(r.breakEven.cents, 3500);
  assert.equal(r.breakEven.percent, "35,0%");
  assert.equal(r.breakEven.roas, "2,86x");
  assert.equal(r.current, 500);
});

test("Ads máximo é o que sobra depois de guardar a margem mínima", () => {
  // 15% de 100 = 15 de lucro guardado: 35 − 15 = 20 de Ads no máximo.
  const r = room();
  assert.equal(r.max.cents, 2000);
  assert.equal(r.max.percent, "20,0%");
  assert.equal(r.state, "within");
  assert.equal(room({ ads: "25,00" }).state, "aboveMax");
  assert.equal(room({ ads: "36,00" }).state, "loss");
});

test("sem margem mínima só há o equilíbrio; kit divide por par", () => {
  assert.equal(room({}, null).max, null);
  const kit = room({ pairs: "2" });
  assert.equal(kit.breakEven.perPair, 1750);
  assert.equal(kit.max.perPair, 1000);
});

test("quando nem sem Ads a margem mínima fecha, o máximo é zero e avisa", () => {
  const r = room({ cost: "70,00" });
  // Sobra 5 antes do Ads; a margem de 15% pede 15.
  assert.equal(r.breakEven.cents, 500);
  assert.equal(r.max.cents, 0);
  assert.equal(r.max.impossible, true);
  assert.equal(room({ cost: "90,00" }).breakEven, null);
});

test("a coluna de Ads mostra o valor efetivo em reais com a regra", () => {
  const note = extra => {
    const d = draft(extra);
    return flat(W.adsEffective(P.calculate(d, "marketplace")));
  };
  assert.equal(note({ ads: "0", adsPercent: "5" }), "R$ 5,00 · 5% do preço");
  assert.equal(note({ ads: "2,00", adsPercent: "5" }), "R$ 7,00 · R$ 2,00 + 5% do preço");
  assert.equal(note({ ads: "6,00" }), "R$ 6,00 · 6,0% do preço");
  assert.equal(note({ ads: "0" }), "");
  assert.equal(W.adsEffective(P.calculate(draft({ price: "" }), "marketplace")), "");
});
