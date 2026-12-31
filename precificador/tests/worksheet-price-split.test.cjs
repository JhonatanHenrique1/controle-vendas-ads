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
const stack = extra => W.priceStack(P.calculate(draft(extra), "marketplace"));
const byKey = list => Object.fromEntries(list.map(part => [part.key, part]));

test("a barra soma 100% do preço de venda e junta as fatias como no raio-x", () => {
  const result = stack();
  assert.equal(result.loss, 0);
  assert.deepEqual(
    result.parts.map(part => part.label),
    ["Custo do produto", "Comissão + taxa fixa", "Imposto", "Frete e afiliado", "Ads", "Lucro líquido"],
  );
  const parts = byKey(result.parts);
  // Preço R$ 100: custo 40, plataforma 12 + 4, imposto 6, frete 3, Ads 5, lucro 30.
  assert.deepEqual(
    [
      parts.cost.value,
      parts.platform.value,
      parts.tax.value,
      parts.delivery.value,
      parts.ads.value,
      parts.profit.value,
    ],
    [4000, 1600, 600, 300, 500, 3000],
  );
  assert.equal(
    result.parts.reduce((sum, part) => sum + part.value, 0),
    result.price,
  );
  assert.equal(Math.round(result.parts.reduce((sum, part) => sum + part.share, 0) * 1e6), 1e6);
  assert.equal(parts.profit.percent, "30,0%");
});

test("fatia zerada não entra na barra", () => {
  const result = stack({ shipping: "0", ads: "0" });
  assert.deepEqual(
    result.parts.map(part => part.key),
    ["cost", "platform", "tax", "profit"],
  );
});

test("no prejuízo não há lucro: as despesas passam do preço e a sobra vira a faixa vermelha", () => {
  const result = stack({ cost: "90,00" });
  // Despesas 90 + 16 + 6 + 3 + 5 = 120 para um preço de 100.
  assert.equal(result.loss, 2000);
  assert.equal(
    result.parts.some(part => part.key === "profit"),
    false,
  );
  assert.equal(
    result.parts.reduce((sum, part) => sum + part.value, 0),
    12000,
  );
  // A faixa vermelha começa onde o preço acaba: 100 de 120.
  assert.equal(Math.round(result.lossStart * 1e4), 8333);
  assert.equal(result.lossPercent, "20,0%");
});

test("linha incompleta não tem barra", () => {
  assert.equal(W.priceStack(P.calculate(draft({ price: "" }), "marketplace")), null);
});
