const { test } = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/js/domain.js");
require("../src/js/kit.js");
require("../src/js/reverse.js");
const W = require("../src/js/worksheet-rules.js");
const S = require("../src/js/storage.js");

const at = "2026-12-18T13:00:00.000Z";
const origin = (overrides = {}) => ({
  item: {
    id: "modelo-interno",
    updatedAt: at,
    draft: {
      ...P.createDraft("live", true),
      name: "Kit fictício",
      pairs: "2",
      cost: "30,00",
      price: "110,00",
      tax: "6",
      commission: "7",
      fixed: "4",
      affiliate: "5",
      ads: "3",
      shipping: "10",
      coupon: "5",
      image: P.placeholder("#d4c5b2"),
      ...overrides,
    },
  },
  mode: "live",
});
const target = W.CHANNELS.find(channel => channel.id === "shopee");
const preset = { commission: "12", fixed: "4,50", tax: "8", affiliate: "9", shipping: "2", adsPercent: "3" };
const plan = (rows, choice = "blank", existing = [], defaults = preset) =>
  W.planChannelCopies(rows, target, defaults, choice, existing);

test("copia nome, kit e custo, com preço vazio e somente as condições do destino", () => {
  const row = origin(),
    original = JSON.stringify(row);
  const [copy] = plan([row]);
  assert.equal(JSON.stringify(row), original);
  assert.equal(copy.productId, row.item.id);
  assert.deepEqual(copy.draft, {
    ...P.createDraft("marketplace", true),
    name: "Kit fictício",
    pairs: "2",
    cost: "30,00",
    price: "",
    preset: "shopee",
    channel: "Shopee",
    commission: "12",
    fixed: "4,50",
    tax: "8",
    affiliate: "",
    ads: "0",
    adsPercent: "3",
    shipping: "2",
    coupon: "",
    couponFunded: false,
  });
});

test("mantém preço por escolha explícita e respeita Ads específico do cliente", () => {
  const [copy] = plan([origin()], "keep", [], { ...preset, ads: "1,20", clientRates: { ads: "1,20" } });
  assert.equal(copy.draft.price, "110,00");
  assert.equal(copy.draft.ads, "1,20");
  assert.equal(copy.draft.adsPercent, "");
  assert.equal(copy.draft.coupon, "");
});

test("sugere preço com Ads percentual e garante ao menos a margem da origem", () => {
  const row = origin(),
    [copy] = plan([row], "margin");
  assert.ok(copy.draft.price);
  const from = P.calculate(row.item.draft, row.mode),
    to = P.calculate(copy.draft, target.mode);
  assert.ok(to.valid);
  assert.ok(BigInt(to.profit) * BigInt(from.base) >= BigInt(from.profit) * BigInt(to.base));
  const [impossible] = plan([row], "margin", [], { ...preset, commission: "95" });
  assert.equal(impossible.draft.price, "");
  assert.match(impossible.note, /sem sugestão segura/i);
});

test("ignora cópias de mesmo modelo e kit e mantém kits diferentes", () => {
  const row = origin();
  const [existing] = plan([row]);
  assert.match(plan([row], "blank", [existing])[0].note, /modelo e kit já existem/);
  assert.ok(plan([origin({ pairs: "3" })], "blank", [existing])[0].draft);
  assert.match(plan([row], "blank", [{ ...existing, productId: "outro" }])[0].note, /este nome e kit/);
  const another = { ...row, item: { ...row.item, id: "outro canal", productId: existing.productId } };
  assert.equal(plan([another])[0].productId, existing.productId);
});

test("persiste o vínculo em nova linha e no backup sem alterar a origem ou outros clientes", () => {
  const row = origin(),
    [copy] = plan([row], "keep");
  const client = { id: "a", name: "Loja teste", live: [row.item], marketplace: [] };
  const other = { id: "b", name: "Outra loja teste", live: [], marketplace: [] };
  const base = { version: 1, activeClientId: "a", clients: [client, other] };
  const outcome = W.prepare(
    base,
    "a",
    [
      {
        id: "item-copiado",
        productId: copy.productId,
        mode: target.mode,
        originalHash: null,
        base: copy.draft,
        values: {},
      },
    ],
    at,
  );
  assert.ok(outcome.ok, outcome.error);
  assert.equal(client.marketplace.length, 0);
  assert.deepEqual(outcome.store.clients[0].live, client.live);
  assert.deepEqual(outcome.store.clients[1], other);
  const item = outcome.store.clients[0].marketplace[0];
  assert.equal(item.productId, row.item.id);
  assert.equal(W.productIdentity(W.copyItem(row.item, "reidentificado")), item.productId);
  const parsed = S.parseBackup(S.buildBackup(outcome.store, at, {}));
  assert.ok(parsed.ok, parsed.error);
  assert.equal(parsed.store.clients[0].marketplace[0].productId, item.productId);
});

// Prévia da cópia: texto das taxas do destino e contagem de rascunhos.
const live = { tax: "8", commission: "6", fixed: "4,00", affiliate: "6" };
const liveFields = ["tax", "commission", "fixed", "affiliate"];
const shopFields = ["tax", "commission", "fixed"];
const plain = text => text.replaceAll("\u00a0", " ");
const status = copies =>
  W.copyCountText(copies.filter(item => !item.skipped).length, copies.filter(item => item.skipped).length);
const four = () =>
  [
    ["Tênis Teste Branco", "1"],
    ["Tênis Teste Branco, kit", "2"],
    ["Sandália Teste Preta", "1"],
    ["Bota Teste Marrom", "1"],
  ].map(([name, pairs], index) => {
    const row = origin({ name, pairs });
    return { ...row, item: { ...row.item, id: "modelo-" + index } };
  });

test("taxas de exemplo: uma pontuação só e a conferência dita uma vez", () => {
  assert.equal(
    plain(W.copyDefaultsNote(live, liveFields)),
    "Alíquota 8%, comissão 6%, taxa fixa R$ 4,00, afiliado 6%. Alíquota, comissão, taxa fixa e afiliado: exemplo do sistema. " +
      "Confira as taxas no contrato e revise o frete antes de salvar.",
  );
});

test("padrões diferentes: do cliente, geral e de exemplo continuam distintos", () => {
  const shop = { tax: "6", commission: "19,95", fixed: "4,00" };
  assert.equal(
    plain(W.copyDefaultsNote({ ...shop, clientRates: { tax: "6" } }, shopFields, " · Ads 5%")),
    "Alíquota 6%, comissão 19,95%, taxa fixa R$ 4,00 · Ads 5%. Alíquota: deste cliente. Comissão e taxa fixa: exemplo do sistema. " +
      "Confira as taxas no contrato e revise o frete antes de salvar.",
  );
  assert.equal(
    plain(W.copyDefaultsNote({ ...shop, generalOwn: true, clientRates: { fixed: "4,00" } }, shopFields)),
    "Alíquota 6%, comissão 19,95%, taxa fixa R$ 4,00. Taxa fixa: deste cliente. Alíquota e comissão: padrão geral. " +
      "Confira o frete e as taxas antes de salvar.",
  );
  assert.equal(
    plain(W.copyDefaultsNote({ ...shop, clientRates: { ...shop } }, shopFields, " · Ads R$ 1,20")),
    "Alíquota 6%, comissão 19,95%, taxa fixa R$ 4,00 · Ads R$ 1,20. Alíquota, comissão e taxa fixa: deste cliente. " +
      "Confira o frete e as taxas antes de salvar.",
  );
});

test("nenhuma combinação de padrões repete ponto, e os decimais ficam como estão", () => {
  const presets = [
    live,
    { ...live, generalOwn: true },
    { ...live, clientRates: { tax: "8" } },
    { ...live, clientRates: { ...live } },
    { ...live, commission: "", fixed: "0,50", tax: "19,95" },
  ];
  for (const preset of presets)
    for (const fields of [liveFields, shopFields])
      for (const ads of ["", " · Ads 5%", " · Ads R$ 1,20"]) {
        const text = plain(W.copyDefaultsNote(preset, fields, ads));
        assert.doesNotMatch(text, /\.\s*\.|,\s*\.|:\s*\./, text);
        assert.match(text, /[^.]\.$/, text);
        assert.match(text, /^Alíquota /, text);
        assert.equal(text.match(/[Cc]onfira/g).length, 1, text);
      }
  assert.match(
    plain(W.copyDefaultsNote(presets[4], shopFields)),
    /^Alíquota 19,95%, comissão em branco, taxa fixa R\$ 0,50\. /,
  );
  // O aviso dos Padrões, fora da cópia, continua com o próprio texto.
  assert.equal(
    W.defaultsOrigin(live, liveFields),
    "Alíquota, comissão, taxa fixa e afiliado: exemplo do sistema, confira no seu contrato.",
  );
});

test("conta rascunhos e produtos ignorados com concordância", () => {
  assert.equal(W.copyCountText(4, 0), "4 rascunhos para criar · nenhum produto ignorado");
  assert.equal(W.copyCountText(1, 0), "1 rascunho para criar · nenhum produto ignorado");
  assert.equal(W.copyCountText(3, 1), "3 rascunhos para criar · 1 produto ignorado");
  assert.equal(W.copyCountText(1, 4), "1 rascunho para criar · 4 produtos ignorados");
  assert.equal(W.copyCountText(0, 1), "Nenhum rascunho para criar · 1 produto ignorado");
  assert.equal(W.copyCountText(0, 4), "Nenhum rascunho para criar · 4 produtos ignorados");
});

test("nenhum, um e quatro duplicados, e destino preenchido em parte", () => {
  const rows = four(),
    all = plan(rows);
  assert.equal(status(all), "4 rascunhos para criar · nenhum produto ignorado");
  assert.equal(status(plan(rows, "blank", all.slice(0, 1))), "3 rascunhos para criar · 1 produto ignorado");
  assert.equal(status(plan(rows, "blank", all)), "Nenhum rascunho para criar · 4 produtos ignorados");
  // Um já vinculado no destino e outro só com o mesmo nome e kit: os dois saem, os demais viram rascunho.
  const mixed = plan(rows, "blank", [all[0], { ...all[2], productId: "outro modelo" }]);
  assert.deepEqual(
    mixed.map(item => Boolean(item.skipped)),
    [true, false, true, false],
  );
  assert.equal(status(mixed), "2 rascunhos para criar · 2 produtos ignorados");
  assert.deepEqual(
    mixed.filter(item => !item.skipped).map(item => item.draft.price),
    ["", ""],
  );
});

test("cada linha da prévia diz o kit com concordância", () => {
  const [single, kit] = plan(four().slice(0, 2));
  assert.equal(W.copyPreviewLine(single), "Tênis Teste Branco · 1 par · Preço em branco");
  assert.equal(W.copyPreviewLine(kit), "Tênis Teste Branco, kit · 2 pares · Preço em branco");
  assert.equal(W.copyPreviewLine({ ...kit, kit: null }), "Tênis Teste Branco, kit · Kit a revisar · Preço em branco");
  assert.equal(
    W.copyPreviewLine({
      name: "Bota Teste Marrom",
      kit: 1,
      skipped: true,
      note: "Este modelo e kit já existem no destino.",
    }),
    "Bota Teste Marrom · 1 par · Este modelo e kit já existem no destino.",
  );
  assert.equal(W.copyPreviewLine(plan(four().slice(0, 1), "keep")[0]), "Tênis Teste Branco · 1 par · Preço 110,00");
});

test("sugere o preço que mantém o mesmo lucro líquido da origem no destino", () => {
  const row = origin(),
    [copy] = W.planChannelCopies([row], target, preset, "profit", []);
  const from = P.calculate(row.item.draft, row.mode),
    to = P.calculate(copy.draft, target.mode);
  assert.ok(to.valid);
  assert.ok(to.profit >= from.profit, "o lucro no destino não fica abaixo do da origem");
  // Um centavo a menos no preço já não chega ao mesmo lucro.
  const cheaper = P.calculate({ ...copy.draft, price: P.formatBR((to.price - 1) / 100) }, target.mode);
  assert.ok(cheaper.profit < from.profit);
  assert.match(copy.note, /mesmo lucro/i);
  const [loss] = W.planChannelCopies([origin({ cost: "500,00" })], target, preset, "profit", []);
  assert.equal(loss.draft.price, "");
  assert.match(loss.note, /prejuízo na origem/i);
});

test("sugere o preço para a margem mínima informada na planilha", () => {
  const [copy] = W.planChannelCopies([origin()], target, preset, "minMargin", [], 20);
  const to = P.calculate(copy.draft, target.mode);
  assert.ok(to.valid && to.profit * 100 >= 20 * to.base - 1e-9);
  const cheaper = P.calculate({ ...copy.draft, price: P.formatBR((to.price - 1) / 100) }, target.mode);
  assert.ok(cheaper.profit * 100 < 20 * cheaper.base);
  assert.match(copy.note, /margem mínima de 20%/i);
  const [missing] = W.planChannelCopies([origin()], target, preset, "minMargin", [], null);
  assert.equal(missing.draft.price, "");
  assert.match(missing.note, /informe a margem mínima/i);
  const [impossible] = W.planChannelCopies([origin()], target, { ...preset, commission: "95" }, "minMargin", [], 20);
  assert.equal(impossible.draft.price, "");
});
