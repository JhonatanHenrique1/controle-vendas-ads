const assert = require("node:assert/strict");
const test = require("node:test");
const P = require("../src/js/domain.js");
const R = require("../src/js/reverse.js");

const draft = {
  ...P.createDraft("marketplace", true),
  name: "Produto",
  channel: "Shopee",
  cost: "45,00",
  commission: "14",
  fixed: "4,00",
  tax: "6",
  shipping: "5,00",
  affiliate: "3",
  adsPercent: "5",
  partnerCommission: true,
};
const calculateAt = (d, cents) => P.calculate({ ...d, price: P.formatBR(cents / 100) }, "marketplace");

test("gross-up em centavos com afiliado, frete, imposto e Ads", () => {
  const solved = R.solve(draft, { kind: "profit", value: 5 });
  assert.equal(solved.price, 8195);
  assert.equal(solved.result.profit, 500);
  assert.ok(calculateAt(draft, solved.price - 1).profit < 500);
  const b = P.breakdown(solved.result);
  assert.equal(b.charges + b.profit, b.price);
  assert.equal(solved.result.affiliate, 246);
  assert.equal(solved.result.ads, 410);
});

test("a meta percentual é sobre o preço e o motor devolve o primeiro centavo viável", () => {
  const solved = R.solve(draft, { kind: "margin", value: 15 });
  assert.ok(solved.result.profit * 100 >= 15 * solved.price);
  const first = Array.from({ length: solved.price }, (_, i) => i + 1).find(
    price => calculateAt(draft, price).profit * 100 >= 15 * price,
  );
  assert.equal(solved.price, first);
  assert.equal(P.suggestPrice(draft, "marketplace", 15).price, solved.price);
});

test("não altera a aplicação de afiliado e Ads em registros antigos", () => {
  const base = { ...draft, price: "100,00", ads: "1,50" };
  delete base.partnerCommission;
  delete base.adsPercent;
  assert.equal(P.calculate(base, "marketplace").affiliate, 0);
  assert.equal(P.calculate(base, "marketplace").ads, 150);
  assert.equal(P.calculate({ ...base, channel: "TikTok Shop" }, "marketplace").affiliate, 300);
  assert.equal(P.calculate({ ...base, adsPercent: "20" }, "live").ads, 150);
});

test("rejeita campos inválidos e taxa total impossível", () => {
  assert.equal(R.solve({ ...draft, adsPercent: "abc" }, { kind: "margin", value: 15 }), null);
  assert.deepEqual(R.solve({ ...draft, commission: "100" }, { kind: "margin", value: 15 }), { impossible: true });
});
