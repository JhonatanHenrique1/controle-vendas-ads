const assert = require("node:assert/strict");
const test = require("node:test");

const P = require("../src/js/domain.js");
require("../src/js/kit.js");
const W = require("../src/js/worksheet-rules.js");
const S = require("../src/js/storage.js");
const publicKeys = [
  "name",
  "pairs",
  "originalPrice",
  "price",
  "coupon",
  "customerPrice",
  "affiliateRate",
  "affiliateValue",
].sort();
const draft = overrides => ({
  ...P.createDraft("live"),
  name: 'Oferta sintética <Kit> & "A"',
  pairs: "3",
  cost: "37,41",
  price: "89,90",
  commission: "6,13",
  fixed: "4,31",
  tax: "11,27",
  ads: "7,83",
  affiliate: "9",
  coupon: "20",
  couponType: "percent",
  couponFunded: false,
  id: "ID-INTERNO-SENTINELA",
  clientId: "CLIENTE-INTERNO-SENTINELA",
  sku: "SKU-INTERNO-SENTINELA",
  privateNote: "ANOTACAO-INTERNA-SENTINELA",
  image: "IMAGEM-INTERNA-SENTINELA",
  ...overrides,
});
const expected = input => {
  const result = P.calculate(input, "live");
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  return {
    name: input.name,
    pairs: P.pairsCount(input),
    originalPrice: String(input.originalPrice ?? "").trim() ? Number(P.toCents(P.parseBR(input.originalPrice))) : null,
    price: result.price,
    coupon: result.coupon,
    customerPrice: result.customerPrice,
    affiliateRate: result.rates.affiliate,
    affiliateValue: result.affiliate,
  };
};

test("a oferta pública tem somente os oito campos permitidos e não modifica o rascunho", () => {
  const input = Object.freeze(draft());
  const before = JSON.stringify(input);
  const offer = W.affiliateOffer(input);
  assert.deepEqual(offer, expected(input));
  assert.deepEqual(Object.keys(offer).sort(), publicKeys);
  assert.equal(JSON.stringify(input), before);
  for (const marker of [
    "ID-INTERNO-SENTINELA",
    "CLIENTE-INTERNO-SENTINELA",
    "SKU-INTERNO-SENTINELA",
    "ANOTACAO-INTERNA-SENTINELA",
    "IMAGEM-INTERNA-SENTINELA",
  ]) {
    assert.ok(!JSON.stringify(offer).includes(marker), marker + " não pode sair na oferta pública");
  }
  assert.notStrictEqual(W.affiliateOffer(input), offer, "Cada chamada entrega um objeto público independente.");
});

test("o pagador do cupom salvo define a comissão do afiliado pela mesma engine financeira", () => {
  const store = draft({ couponFunded: false });
  const platform = draft({ couponFunded: true });
  assert.deepEqual(W.affiliateOffer(store), expected(store));
  assert.deepEqual(W.affiliateOffer(platform), expected(platform));
  assert.equal(W.affiliateOffer(store).customerPrice, 7192);
  assert.equal(W.affiliateOffer(store).affiliateValue, 647);
  assert.equal(W.affiliateOffer(platform).customerPrice, 7192);
  assert.equal(W.affiliateOffer(platform).affiliateValue, 809);
  assert.equal(W.affiliateOffer(store).affiliateRate, 9);
});

test("preço, cupom, valor do cliente e comissão são centavos totais da venda ou do kit", () => {
  for (const pairs of ["1", "2", "3", "4"]) {
    for (const couponType of ["percent", "fixed"]) {
      for (const couponFunded of [false, true]) {
        const input = draft({ pairs, price: "149,87", coupon: "17,25", affiliate: "9,75", couponType, couponFunded });
        const offer = W.affiliateOffer(input);
        assert.deepEqual(offer, expected(input), `${pairs} pares, ${couponType}, plataforma=${couponFunded}`);
        assert.equal(offer.pairs, Number(pairs));
        for (const key of ["price", "coupon", "customerPrice", "affiliateValue"])
          assert.ok(Number.isSafeInteger(offer[key]), key + " em centavos");
        assert.equal(offer.price, 14987, "Preço do kit permanece total, sem divisão pelo número de pares.");
        assert.equal(offer.affiliateRate, 9.75);
      }
    }
  }
});

test("cupom zero e comissão zero são ofertas válidas e mantêm zero explícito", () => {
  for (const coupon of ["", "0", "0,00"]) {
    const input = draft({ coupon, affiliate: "0" });
    assert.deepEqual(W.affiliateOffer(input), expected(input));
    assert.equal(W.affiliateOffer(input).coupon, 0);
    assert.equal(W.affiliateOffer(input).affiliateRate, 0);
    assert.equal(W.affiliateOffer(input).affiliateValue, 0);
    assert.equal(W.affiliateOffer(input).customerPrice, 8990);
  }
  const fullCoupon = draft({ couponType: "fixed", coupon: "89,90", couponFunded: false });
  assert.deepEqual(W.affiliateOffer(fullCoupon), expected(fullCoupon));
  assert.equal(W.affiliateOffer(fullCoupon).customerPrice, 0);
  assert.equal(W.affiliateOffer(fullCoupon).affiliateValue, 0);
});

test("uma linha incompleta ou inválida não produz oferta nem converte erro em comissão zero", () => {
  const invalid = [
    { price: "" },
    { price: "abc" },
    { price: "0" },
    { cost: "" },
    { cost: "-1" },
    { name: "   " },
    { pairs: "0" },
    { pairs: "5" },
    { affiliate: "abc" },
    { affiliate: "-1" },
    { affiliate: "101" },
    { coupon: "101" },
    { couponType: "fixed", coupon: "100" },
    { tax: "inválido" },
    { commission: "101" },
  ];
  for (const fields of invalid) assert.equal(W.affiliateOffer(draft(fields)), null, JSON.stringify(fields));
});

test("preço original é uma referência opcional em centavos, com legado vazio e zero explícito válidos", () => {
  for (const [value, cents] of [
    [undefined, null],
    ["", null],
    ["   ", null],
    ["0", 0],
    ["0,00", 0],
    ["199,90", 19990],
    ["1.234,56", 123456],
  ]) {
    const input = draft(value === undefined ? {} : { originalPrice: value });
    assert.equal(W.validate(input).valid, true, String(value));
    assert.deepEqual(W.affiliateOffer(input), expected(input));
    assert.equal(W.affiliateOffer(input).originalPrice, cents, String(value));
  }
});

test("referência válida ou inválida não muda o cálculo, mas erro de referência bloqueia oferta e gravação", () => {
  const input = draft(),
    baseline = P.calculate(input, "live");
  for (const originalPrice of ["0", "59,90", "999,90", "inválido", "-1", null, 199.9]) {
    const candidate = { ...input, originalPrice };
    assert.deepEqual(P.calculate(candidate, "live"), baseline, String(originalPrice));
    const checked = W.validate(candidate);
    assert.deepEqual(checked.result, baseline, "Resultado financeiro continua disponível para " + originalPrice);
    if (["inválido", "-1", null, 199.9].includes(originalPrice)) {
      assert.equal(checked.valid, false);
      assert.ok(checked.errors.originalPrice);
      assert.equal(W.affiliateOffer(candidate), null);
    } else assert.deepEqual(W.affiliateOffer(candidate), expected(candidate));
  }
});

const at = "2026-11-17T18:00:00.000Z";
const storeFor = entries => ({
  version: 1,
  activeClientId: "cliente-sintetico",
  clients: [
    {
      id: "cliente-sintetico",
      name: "Cliente",
      marketplace: [],
      live: entries.map((input, index) => ({
        id: "registro-sintetico-" + index,
        worksheetSourceId: "new",
        updatedAt: at,
        draft: { ...input, image: "" },
      })),
    },
  ],
});

test("cópia, gravação e backup preservam a referência e aceitam registros legados", () => {
  const inputs = [
    draft(),
    draft({ originalPrice: "" }),
    draft({ originalPrice: "0" }),
    draft({ originalPrice: "199,90" }),
  ];
  const store = storeFor(inputs),
    before = P.clone(store);
  const copied = W.duplicateClient(store.clients[0], "Cópia sintética", at);
  assert.deepEqual(
    copied.live.map(item => item.draft.originalPrice),
    [undefined, "", "0", "199,90"],
  );
  assert.ok(copied.live.every(item => !store.clients[0].live.some(source => source.id === item.id)));
  assert.deepEqual(
    P.calculate(draft({ originalPrice: "inválido" }), "live"),
    P.calculate(inputs[0], "live"),
    "a referência não entra na conta",
  );
  const imported = S.parseBackup(S.buildBackup(store, at, {}));
  assert.equal(imported.ok, true, imported.error);
  assert.deepEqual(imported.store, store);
  const current = store.clients[0].live[0];
  const saved = W.prepare(
    store,
    store.activeClientId,
    [{ id: current.id, originalHash: W.signature(current), values: { originalPrice: "249,90" } }],
    at,
  );
  assert.equal(saved.ok, true, saved.error);
  assert.equal(saved.store.clients[0].live[0].draft.originalPrice, "249,90");
  assert.deepEqual(P.calculate(saved.store.clients[0].live[0].draft, "live"), P.calculate(current.draft, "live"));
  assert.equal(
    W.prepare(
      store,
      store.activeClientId,
      [{ id: current.id, originalHash: W.signature(current), values: { originalPrice: "inválido" } }],
      at,
    ).ok,
    false,
  );
  assert.deepEqual(store, before, "Copiar, exportar e preparar gravação não modificam os registros de origem.");
});

test("backup rejeita referência fornecida inválida e continua aceitando campo opcional ausente", () => {
  for (const originalPrice of ["inválido", "-1", null, 199.9, "9".repeat(201)]) {
    const parsed = S.parseBackup(S.buildBackup(storeFor([draft({ originalPrice })]), at, {}));
    assert.equal(parsed.ok, false, String(originalPrice));
    assert.match(parsed.error, /preço original/i);
  }
  assert.equal(S.parseBackup(S.buildBackup(storeFor([draft()]), at, {})).ok, true);
});
