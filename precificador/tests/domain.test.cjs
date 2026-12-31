const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const domainPath = path.join(__dirname, "../src/js/domain.js");
const P = fs.existsSync(domainPath) ? require(domainPath) : {};

test("TikTok Shop desconta o afiliado junto com as taxas e o frete", () => {
  const draft = {
    ...P.createDraft("marketplace"),
    channel: "TikTok Shop",
    preset: "tiktok-shop",
    price: "74,90",
    cost: "38,00",
    commission: "16",
    fixed: "4,00",
    tax: "7",
    ads: "1,50",
    shipping: "6,00",
    affiliate: "10",
  };
  const result = P.calculate(draft, "marketplace");
  assert.equal(result.valid, true);
  assert.equal(result.affiliate, 749);
  assert.equal(result.returnValue, 4019);
  assert.equal(result.profit, 69);
  assert.equal(result.rates.affiliate, 10);
  const parts = P.breakdown(result);
  assert.equal(parts.charges + parts.profit, result.price);
  assert.ok(parts.parts.some(part => part.key === "affiliate" && part.value === 749));
  // Os outros marketplaces continuam ignorando a taxa de afiliado antiga.
  assert.equal(P.calculate({ ...draft, channel: "Shein", affiliate: "inválido" }, "marketplace").profit, 818);
});

test("o erro do Ads em porcentagem escreve Ads como o rótulo do campo", () => {
  const draft = {
    ...P.createDraft("marketplace"),
    channel: "Shopee",
    preset: "shopee",
    price: "100,00",
    cost: "40,00",
  };
  assert.equal(
    P.calculate({ ...draft, adsPercent: "120" }, "marketplace").errors.adsPercent,
    "Informe um percentual de 0 a 100 para Ads em porcentagem (ex.: 5)",
  );
});

test("afiliado do TikTok Shop aceita decimal e zero; informa vazio e rejeita percentual inválido", () => {
  const draft = { ...P.createDraft("marketplace"), channel: "TikTok Shop", price: "100,00" };
  assert.equal(P.calculate({ ...draft, affiliate: "7,5" }, "marketplace").affiliate, 750);
  assert.equal(P.calculate({ ...draft, affiliate: "0" }, "marketplace").affiliate, 0);
  for (const affiliate of ["101", "-1", "abc"]) {
    assert.match(P.calculate({ ...draft, affiliate }, "marketplace").errors.affiliate, /percentual de 0 a 100/);
  }
  delete draft.affiliate; // Backup de quando o campo ainda não existia.
  const result = P.calculate(draft, "marketplace");
  assert.equal(result.valid, true);
  assert.equal(result.affiliate, 0);
  assert.ok(result.blankAsZero.includes("affiliate"));
});

test("preço sugerido do TikTok Shop inclui afiliado, atinge a margem e confere um centavo a menos", () => {
  const draft = {
    ...P.createDraft("marketplace"),
    channel: "TikTok Shop",
    commission: "16",
    tax: "7",
    affiliate: "10",
    cost: "38,00",
    fixed: "4,00",
    shipping: "6,00",
    ads: "1,50",
  };
  for (const target of [0, 20, 35]) {
    const suggestion = P.suggestPrice(draft, "marketplace", target);
    assert.equal(suggestion.impossible, false);
    assert.ok(suggestion.result.profit * 100 >= target * suggestion.result.base);
    const less = P.calculate({ ...draft, price: P.formatBR((suggestion.price - 1) / 100) }, "marketplace");
    assert.ok(less.profit * 100 < target * less.base);
  }
  assert.deepEqual(P.suggestPrice({ ...draft, commission: "50", tax: "20", affiliate: "30" }, "marketplace", 0), {
    impossible: true,
  });
});

test("lê valores com vírgula ou ponto e não trata vazio como zero", () => {
  assert.equal(typeof P.parseBR, "function", "falta a leitura de números");
  for (const [input, expected] of [
    ["R$ 1.234,56", 1234.56],
    ["  55,00  ", 55],
    ["1234.56", 1234.56],
    ["0,75", 0.75],
    ["1.234", 1234],
    ["1.234.567", 1234567],
    ["10.0750", 10.075],
    ["-19,90", -19.9],
    [0, 0],
    ["", null],
    ["  ", null],
    [null, null],
    [undefined, null],
    ["abc", null],
    ["12.34,56", null],
    ["12,3,4", null],
    ["1e3", null],
    [Infinity, null],
    [NaN, null],
    [true, null],
  ])
    assert.equal(P.parseBR(input), expected, String(input));
});

test("os exemplos da live batem com a conta de referência, com cupom pago pela plataforma", () => {
  assert.equal(typeof P.createDraft, "function");
  const r = P.calculate(P.createDraft("live"), "live");
  assert.deepEqual(r.errors, {});
  assert.equal(r.valid, true);
  for (const [key, value] of Object.entries({
    cost: 5500,
    price: 12000,
    coupon: 1200,
    customerPrice: 10800,
    base: 12000,
    commission: 720,
    fixed: 400,
    platform: 1120,
    tax: 960,
    affiliate: 720,
    shipping: 0,
    ads: 1200,
    returnValue: 9200,
    profit: 2500,
  }))
    assert.equal(r[key], value, key);
  assert.ok(Math.abs(r.margin - 20.833333333333332) < 1e-10);
  assert.ok(Math.abs(r.markup - 118.18181818181819) < 1e-10);
});

test("cupom pago pela loja diminui a base das taxas e o lucro", () => {
  const d = P.createDraft("live");
  d.couponFunded = false;
  const r = P.calculate(d, "live");
  assert.equal(r.valid, true);
  assert.equal(r.base, 10800);
  assert.equal(r.commission, 648);
  assert.equal(r.tax, 864);
  assert.equal(r.affiliate, 648);
  assert.equal(r.returnValue, 8240);
  assert.equal(r.profit, 1540);
});

test("cupom em reais é cobrado em centavos e respeita quem paga", () => {
  const d = { ...P.createDraft("live"), couponType: "fixed", coupon: "15,55", couponFunded: false };
  const r = P.calculate(d, "live");
  assert.equal(r.valid, true);
  assert.equal(r.coupon, 1555);
  assert.equal(r.base, 10445);
  assert.equal(r.commission, 627);
  assert.equal(r.tax, 836);
  assert.equal(r.affiliate, 627);
  assert.equal(r.returnValue, 7955);
  assert.equal(r.profit, 1255);
});

test("os exemplos de marketplace incluem o frete na conta de referência", () => {
  const r = P.calculate(P.createDraft("marketplace"), "marketplace");
  assert.equal(r.valid, true);
  for (const [key, value] of Object.entries({
    cost: 5500,
    price: 14000,
    base: 14000,
    commission: 2240,
    fixed: 600,
    platform: 2840,
    tax: 840,
    affiliate: 0,
    shipping: 1990,
    ads: 1000,
    returnValue: 8330,
    profit: 1830,
  }))
    assert.equal(r[key], value, key);
});

test("marketplace ignora cupom e usa o preço inteiro", () => {
  const d = { ...P.createDraft("marketplace"), coupon: "10,00", couponType: "percent", couponFunded: false };
  const r = P.calculate(d, "marketplace");
  assert.equal(r.valid, true);
  assert.equal(r.coupon, 0);
  assert.equal(r.customerPrice, 14000);
  assert.equal(r.base, 14000);
  assert.equal(r.profit, 1830);
});

test("cada taxa em porcentagem é arredondada sozinha para o centavo mais próximo", () => {
  const d = {
    ...P.createDraft("live"),
    price: "1,01",
    cost: "0,01",
    commission: "50",
    tax: "50",
    affiliate: "50",
    fixed: "0",
    ads: "0",
    coupon: "0",
  };
  const r = P.calculate(d, "live");
  assert.equal(r.valid, true);
  assert.equal(r.commission, 51);
  assert.equal(r.tax, 51);
  assert.equal(r.affiliate, 51);
  assert.equal(r.profit, -53);
});

test("meio centavo arredonda para cima, sem erro de ponto flutuante", () => {
  const d = {
    ...P.createDraft("live"),
    cost: "10.0750",
    price: "20.0050",
    commission: "0",
    fixed: "0",
    tax: "0",
    affiliate: "0",
    ads: "0",
    coupon: "0",
  };
  const r = P.calculate(d, "live");
  assert.equal(r.valid, true);
  assert.equal(r.cost, 1008);
  assert.equal(r.price, 2001);
  assert.equal(r.profit, 993);
});

test("custo vazio, zero ou negativo não gera lucro", () => {
  for (const cost of ["", "0", "-0,01"]) {
    const r = P.calculate({ ...P.createDraft("live"), cost }, "live");
    assert.equal(r.valid, false);
    assert.equal(r.errors.cost, "Informe um custo maior que zero para calcular o lucro (ex.: 55,00)");
    assert.equal(r.profit, null);
    assert.equal(r.margin, null);
  }
});

test("rascunho vazio espera o preço e não mostra lucro", () => {
  const d = P.createDraft("live", true);
  assert.equal(d.name, "");
  assert.equal(d.image, "");
  assert.equal(d.cost, "");
  assert.equal(d.price, "");
  const r = P.calculate(d, "live");
  assert.equal(r.valid, false);
  assert.ok(r.errors.price);
  assert.equal(r.errors.cost, undefined);
  assert.equal(r.profit, null);
});

test("recusa valor negativo, texto inválido e porcentagem fora do limite", () => {
  for (const [field, value] of [
    ["price", "-1"],
    ["fixed", "-1"],
    ["ads", "-1"],
    ["commission", "101"],
    ["tax", "-1"],
    ["affiliate", "101"],
    ["coupon", "101"],
    ["ads", "não sei"],
  ]) {
    const r = P.calculate({ ...P.createDraft("live"), [field]: value }, "live");
    assert.equal(r.valid, false, `${field}=${value}`);
    assert.ok(r.errors[field], `${field}=${value}`);
    assert.equal(r.profit, null);
  }
});

test("campo que o canal não mostra não muda validação nem resultado", () => {
  const live = P.calculate({ ...P.createDraft("live"), shipping: "-999" }, "live");
  assert.equal(live.valid, true);
  assert.equal(live.shipping, 0);
  assert.equal(live.profit, 2500);
  const market = P.calculate(
    { ...P.createDraft("marketplace"), affiliate: "abc", couponType: "invalid", coupon: "-999" },
    "marketplace",
  );
  assert.equal(market.valid, true);
  assert.equal(market.affiliate, 0);
  assert.equal(market.coupon, 0);
  assert.equal(market.customerPrice, 14000);
  assert.equal(market.profit, 1830);
  assert.ok(P.calculate({ ...P.createDraft("marketplace"), shipping: "-1" }, "marketplace").errors.shipping);
});

test("markup é o quanto o preço passa do custo, antes das despesas", () => {
  const live = P.calculate(P.createDraft("live"), "live");
  const higherAds = P.calculate({ ...P.createDraft("live"), ads: "50,00" }, "live");
  const sellerCoupon = P.calculate({ ...P.createDraft("live"), couponFunded: false }, "live");
  assert.ok(Math.abs(live.markup - 118.18181818181819) < 1e-10);
  assert.equal(higherAds.markup, live.markup);
  assert.ok(Math.abs(sellerCoupon.markup - 96.36363636363636) < 1e-10);
});

test("uma precificação nova não traz ads, frete nem cupom que ninguém digitou", () => {
  const live = P.createDraft("live", true),
    market = P.createDraft("marketplace", true);
  for (const draft of [live, market]) {
    assert.equal(draft.ads, "");
    assert.equal(draft.shipping, "");
    assert.equal(draft.coupon, "");
  }
  // Despesa em branco vale zero e é informada para a tela avisar.
  const typed = { cost: "55,00", price: "120,00" };
  const liveResult = P.calculate({ ...live, ...typed }, "live");
  assert.equal(liveResult.ads, 0);
  assert.equal(liveResult.coupon, 0);
  assert.deepEqual(
    liveResult.blankAsZero.filter(key => key === "ads" || key === "shipping"),
    ["ads"],
  );
  const marketResult = P.calculate({ ...market, ...typed }, "marketplace");
  assert.equal(marketResult.shipping, 0);
  assert.deepEqual(
    marketResult.blankAsZero.filter(key => key === "ads" || key === "shipping"),
    ["shipping", "ads"],
  );
  // Os rascunhos de exemplo mantêm os valores deles.
  assert.equal(P.createDraft("live").ads, "12,00");
  assert.equal(P.createDraft("marketplace").shipping, "19,90");
});

// Até a pessoa escolher, a loja paga o cupom, para o lucro não parecer maior.
test("o cupom de uma precificação nova começa pago pela loja", () => {
  const draft = {
    ...P.createDraft("live", true),
    cost: "55,00",
    price: "120,00",
    coupon: "10",
    commission: "6",
    fixed: "4,00",
    tax: "8",
    affiliate: "6",
  };
  assert.equal(draft.couponFunded, false);
  const store = P.calculate(draft, "live");
  const platform = P.calculate({ ...draft, couponFunded: true }, "live");
  assert.equal(store.base, 10800);
  assert.equal(platform.base, 12000);
  assert.ok(store.profit < platform.profit);
  assert.equal(P.createDraft("live").couponFunded, true); // demonstration example unchanged
});

test("lucro sobre o custo usa o lucro final e não muda o markup", () => {
  const draft = {
    ...P.createDraft("marketplace"),
    channel: "TikTok Shop",
    price: "74,90",
    cost: "38,00",
    commission: "16",
    fixed: "4,00",
    tax: "7",
    ads: "1,50",
    shipping: "6,00",
    affiliate: "10",
  };
  const result = P.calculate(draft, "marketplace");
  assert.ok(Math.abs(result.profitOnCost - (69 / 3800) * 100) < 1e-10);
  assert.ok(Math.abs(result.markup - ((7490 - 3800) / 3800) * 100) < 1e-10);
  const loss = P.calculate({ ...draft, cost: "70,00" }, "marketplace");
  assert.ok(loss.profitOnCost < 0);
  assert.ok(Math.abs(loss.profitOnCost - (loss.profit / loss.cost) * 100) < 1e-10);
  assert.equal(P.calculate({ ...draft, cost: "" }, "marketplace").profitOnCost, null);
});

test("há taxas de exemplo para cada canal e uma opção personalizada", () => {
  assert.deepEqual(
    P.presets.live.map(p => p.label),
    ["TikTok Live", "Shopee", "Mercado Livre", "Shein", "Personalizado"],
  );
  assert.deepEqual(
    P.presets.marketplace.map(p => p.label),
    ["ML Premium", "ML Clássico", "Shopee", "Shein", "TikTok Shop", "Personalizado"],
  );
  // O nome do canal não se repete no mesmo modo: a tela separa as listas por ele.
  for (const mode of ["live", "marketplace"]) {
    const channels = P.presets[mode].map(p => p.channel);
    assert.equal(new Set(channels).size, channels.length, mode);
  }
  assert.equal(P.presets.live[0].channel, "TikTok Live");
  assert.equal(P.presets.marketplace.find(p => p.id === "tiktok-shop").channel, "TikTok Shop");
  assert.equal(P.presets.live[0].id, "tiktok-live");
  assert.equal(P.presets.marketplace[0].id, "mercado-livre");
  assert.equal(P.presets.marketplace[0].channel, "Mercado Livre (Premium)");
  assert.equal(P.presets.marketplace[1].channel, "Mercado Livre (Clássico)");
});

test("cupom em reais pode ser igual ao preço, mas não maior", () => {
  const d = { ...P.createDraft("live"), couponType: "fixed", coupon: "120,01" };
  assert.ok(P.calculate(d, "live").errors.coupon);
  d.coupon = "120,00";
  const r = P.calculate(d, "live");
  assert.equal(r.valid, true);
  assert.equal(r.customerPrice, 0);
});

test("taxa ou despesa opcional vazia não cobra nada", () => {
  const d = {
    ...P.createDraft("live"),
    commission: "",
    fixed: "",
    tax: "",
    affiliate: "",
    ads: "",
    shipping: "",
    coupon: "",
  };
  const r = P.calculate(d, "live");
  assert.equal(r.valid, true);
  assert.equal(r.returnValue, 12000);
  assert.equal(r.profit, 6500);
});

test("despesa em branco vale zero e entra na lista que a tela avisa", () => {
  const live = P.calculate({ ...P.createDraft("live"), ads: "", tax: " ", commission: "", shipping: "" }, "live");
  assert.equal(live.valid, true);
  assert.deepEqual(live.blankAsZero, ["commission", "tax", "ads"]);
  assert.deepEqual(P.calculate(P.createDraft("live"), "live").blankAsZero, []);
  const market = P.calculate({ ...P.createDraft("marketplace"), shipping: "", affiliate: "" }, "marketplace");
  assert.deepEqual(market.blankAsZero, ["shipping"]);
  const typedZero = P.calculate({ ...P.createDraft("live"), tax: "0" }, "live");
  assert.deepEqual(typedZero.blankAsZero, []);
  assert.deepEqual(P.calculate({ ...P.createDraft("live"), price: "", ads: "" }, "live").blankAsZero, ["ads"]);
});

test("a mensagem de erro mostra um exemplo do formato", () => {
  const r = P.calculate({ ...P.createDraft("marketplace"), shipping: "abc", tax: "120" }, "marketplace");
  assert.match(r.errors.shipping, /\(ex\.: 19,90\)$/);
  assert.match(r.errors.tax, /\(ex\.: 8\)$/);
  assert.match(P.calculate({ ...P.createDraft("live"), price: "" }, "live").errors.price, /\(ex\.: 120,00\)$/);
});

test("a divisão do preço fecha no centavo nos três exemplos", () => {
  const cases = [
    [P.createDraft("live"), "live", 9200, 2500],
    [{ ...P.createDraft("live"), couponFunded: false }, "live", 8240, 1540],
    [P.createDraft("marketplace"), "marketplace", 8330, 1830],
  ];
  for (const [draft, mode, returnValue, profit] of cases) {
    const r = P.calculate(draft, mode);
    assert.equal(r.base - r.commission - r.fixed - r.tax - r.affiliate - r.shipping, returnValue, mode);
    assert.equal(r.returnValue, returnValue, mode);
    assert.equal(r.returnValue - r.cost - r.ads, profit, mode);
    assert.equal(r.profit, profit, mode);
    assert.equal(r.platform, r.commission + r.fixed, mode);
  }
  const live = P.calculate(P.createDraft("live"), "live");
  assert.deepEqual(live.rates, { commission: 6, tax: 8, affiliate: 6, adsPercent: 0, coupon: 10 });
  assert.equal(P.rate(6), "6%");
  assert.equal(P.rate(6.5), "6,5%");
  assert.equal(P.rate(null), "—");
  assert.equal(P.calculate({ ...P.createDraft("live"), couponType: "fixed", coupon: "5" }, "live").rates.coupon, null);
});

test("recusa valores grandes demais para uma conta exata", () => {
  let d = { ...P.createDraft("live"), price: "9007199254740992" };
  assert.ok(P.calculate(d, "live").errors.price);
  d = { ...P.createDraft("live"), cost: "80000000000000", ads: "80000000000000" };
  const r = P.calculate(d, "live");
  assert.equal(r.valid, false);
  assert.equal(r.profit, null);
});

test("formata centavos, decimais e valores ausentes do mesmo jeito", () => {
  assert.equal(P.money(123456).replace(/\s/g, " "), "R$ 1.234,56");
  assert.equal(P.money(-250).replace(/\s/g, " "), "-R$ 2,50");
  assert.equal(P.formatBR(1234.5), "1.234,50");
  assert.equal(P.pct(20.83333), "20,8%");
  assert.equal(P.money(null), "—");
  assert.equal(P.pct(null), "—");
  assert.equal(P.formatBR(null), "—");
});

test("os dados de exemplo têm dois calçados por cliente e modo", () => {
  const s = P.seedStore();
  assert.equal(s.version, 1);
  assert.equal(s.clients.length, 2);
  assert.ok(s.clients.some(c => c.id === s.activeClientId));
  const ids = new Set(s.clients.map(c => c.id));
  let count = 0;
  for (const client of s.clients)
    for (const mode of ["live", "marketplace"]) {
      assert.equal(client[mode].length, 2);
      for (const item of client[mode]) {
        assert.ok(!ids.has(item.id));
        ids.add(item.id);
        assert.ok(!Number.isNaN(Date.parse(item.updatedAt)));
        assert.equal(P.calculate(item.draft, mode).valid, true);
        assert.match(item.draft.image, /^data:image\/svg\+xml/);
        count++;
      }
    }
  assert.equal(count, 8);
  s.clients[0].live[0].draft.price = "999,00";
  assert.notEqual(s.clients[0].live[1].draft.price, "999,00");
  assert.notEqual(P.seedStore().clients[0].live[0].draft.price, "999,00");
});

test("copiar um rascunho não altera o original, e a imagem padrão é um SVG local", () => {
  const d = P.createDraft("live");
  const c = P.clone(d);
  c.price = "1,00";
  assert.equal(d.price, "120,00");
  const svg = decodeURIComponent(P.placeholder("#c39977").split(",")[1]);
  assert.match(svg, /<svg/);
  assert.match(svg, /#c39977/);
  assert.doesNotMatch(svg, /(?:href|src)=["']https?:\/\//g, "o SVG não pode carregar imagem de fora");
  assert.notEqual(P.uid(), P.uid());
});

// ---- Para onde vai o preço ----------------------------------------------------------------------

const sumParts = parts => parts.reduce((sum, part) => sum + part.value, 0);

test("a divisão do preço fecha no centavo com cupom pago pela plataforma", () => {
  // Exemplo de cupom financiado pela plataforma.
  const draft = {
    ...P.createDraft("live"),
    cost: "33,00",
    price: "52,90",
    commission: "6",
    fixed: "6,00",
    tax: "10",
    affiliate: "0",
    ads: "0,00",
    coupon: "20",
    couponType: "percent",
    couponFunded: true,
  };
  const parts = P.breakdown(P.calculate(draft, "live"));
  assert.deepEqual(
    parts.parts.map(part => [part.key, part.value]),
    [
      ["cost", 3300],
      ["platform", 917],
      ["tax", 529],
    ],
  );
  assert.equal(parts.profit, 544);
  assert.equal(parts.loss, 0);
  assert.equal(sumParts(parts.parts) + parts.profit, 5290);
});

test("cupom pago pela loja é uma parte separada do preço", () => {
  for (const [coupon, couponType] of [
    ["15", "percent"],
    ["12,00", "fixed"],
  ]) {
    const draft = { ...P.createDraft("live"), coupon, couponType, couponFunded: false };
    const result = P.calculate(draft, "live");
    const parts = P.breakdown(result);
    const storeCoupon = parts.parts.find(part => part.key === "coupon");
    assert.equal(storeCoupon.value, result.price - result.base, couponType);
    assert.equal(storeCoupon.value, result.coupon, couponType);
    assert.equal(sumParts(parts.parts) + parts.profit, result.price, couponType);
  }
});

test("no marketplace a divisão tem frete e Ads, e nunca cupom", () => {
  const draft = { ...P.createDraft("marketplace"), shipping: "18,90", ads: "4,50" };
  const result = P.calculate(draft, "marketplace");
  const parts = P.breakdown(result);
  assert.ok(parts.parts.some(part => part.key === "shipping" && part.value === 1890));
  assert.ok(parts.parts.some(part => part.key === "ads" && part.value === 450));
  assert.equal(
    parts.parts.some(part => part.key === "coupon"),
    false,
  );
  assert.equal(sumParts(parts.parts) + parts.profit, result.price);
});

test("no prejuízo, as despesas passam do preço exatamente no valor da perda", () => {
  const draft = { ...P.createDraft("live"), cost: "80,00", price: "60,00" };
  const result = P.calculate(draft, "live");
  const parts = P.breakdown(result);
  assert.ok(result.profit < 0);
  assert.equal(parts.loss, -result.profit);
  assert.equal(parts.charges, result.price + parts.loss);
  assert.equal(sumParts(parts.parts), parts.charges);
});

test("a divisão fecha em todas as combinações de taxas e fica vazia sem preço completo", () => {
  for (const price of ["0,01", "19,99", "52,90", "133,33"])
    for (const rate of ["0", "6", "12,5", "33,3"])
      for (const funded of [true, false])
        for (const mode of ["live", "marketplace"]) {
          const draft = {
            ...P.createDraft(mode),
            price,
            commission: rate,
            tax: rate,
            affiliate: rate,
            couponFunded: funded,
            shipping: "3,33",
            ads: "1,11",
          };
          const result = P.calculate(draft, mode);
          if (!result.valid) continue;
          const parts = P.breakdown(result);
          assert.equal(sumParts(parts.parts) + parts.profit, result.price, `${mode} ${price} ${rate} ${funded}`);
          assert.ok(
            parts.parts.every(part => part.value > 0),
            "só aparece o que tem custo",
          );
        }
  assert.equal(P.breakdown(P.calculate({ ...P.createDraft("live"), price: "" }, "live")), null);
});

// ---- Preço sugerido -----------------------------------------------------------------------------

const atPrice = (draft, mode, cents) => P.calculate({ ...draft, price: P.formatBR(cents / 100) }, mode);
const reaches = (result, target) => result.valid && result.profit * 100 >= target * result.base - 1e-9;
const SUGGEST_CASES = [
  [
    "live",
    {
      cost: "33,00",
      commission: "6",
      fixed: "6,00",
      tax: "10",
      affiliate: "0",
      ads: "0,00",
      coupon: "20",
      couponType: "percent",
      couponFunded: true,
    },
  ],
  [
    "live",
    {
      cost: "60,00",
      commission: "6",
      fixed: "4,00",
      tax: "8",
      affiliate: "5",
      ads: "3,00",
      coupon: "10",
      couponType: "percent",
      couponFunded: false,
    },
  ],
  [
    "live",
    {
      cost: "35,00",
      commission: "14",
      fixed: "4,00",
      tax: "6",
      affiliate: "6",
      ads: "0,00",
      coupon: "5,00",
      couponType: "fixed",
      couponFunded: false,
    },
  ],
  ["marketplace", { cost: "40,00", commission: "14", fixed: "4,00", tax: "6", shipping: "18,90", ads: "2,50" }],
  [
    "live",
    {
      cost: "0,10",
      commission: "6",
      fixed: "0,00",
      tax: "6",
      affiliate: "0",
      ads: "0,00",
      coupon: "0",
      couponType: "percent",
      couponFunded: true,
    },
  ],
];

test("o preço sugerido é o menor que atinge a margem, no centavo", () => {
  for (const [mode, fields] of SUGGEST_CASES)
    for (const target of [0, 12.5, 20, 35]) {
      const draft = { ...P.createDraft(mode), ...fields, price: "" };
      const suggestion = P.suggestPrice(draft, mode, target);
      assert.ok(suggestion && !suggestion.impossible, `${mode} ${fields.cost} ${target}`);
      const result = atPrice(draft, mode, suggestion.price);
      assert.ok(reaches(result, target), `${mode} ${fields.cost} ${target}: reaches`);
      assert.ok(
        !reaches(atPrice(draft, mode, suggestion.price - 1), target),
        `${mode} ${fields.cost} ${target}: one cent less does not`,
      );
      assert.equal(suggestion.result.profit, result.profit);
    }
});

test("no preço mínimo o lucro é zero ou poucos centavos", () => {
  const draft = { ...P.createDraft("live"), ...SUGGEST_CASES[0][1], price: "52,90" };
  const minimum = P.suggestPrice(draft, "live", 0);
  assert.ok(minimum.result.profit >= 0 && minimum.result.profit <= 1, String(minimum.result.profit));
  assert.ok(minimum.price < 5290, "o preço salvo está acima do mínimo");
  const twenty = P.suggestPrice(draft, "live", 20);
  assert.ok(twenty.price > 5290, "o preço salvo está abaixo do que dá 20%");
});

test("sem margem depois das taxas, não há preço possível", () => {
  const draft = {
    ...P.createDraft("live"),
    cost: "10,00",
    commission: "50",
    tax: "30",
    affiliate: "15",
    fixed: "0,00",
    ads: "0,00",
    coupon: "0",
    price: "",
  };
  assert.equal(P.suggestPrice(draft, "live", 10).impossible, true);
  assert.equal(P.suggestPrice(draft, "live", 0).impossible, false);
  const allCoupon = {
    ...P.createDraft("live"),
    cost: "10,00",
    coupon: "100",
    couponType: "percent",
    couponFunded: false,
    price: "",
  };
  assert.equal(P.suggestPrice(allCoupon, "live", 0).impossible, true);
});

test("sem custo ou taxa válida não há sugestão, e meta inválida é recusada", () => {
  assert.equal(P.suggestPrice({ ...P.createDraft("live"), cost: "" }, "live", 20), null);
  assert.equal(P.suggestPrice({ ...P.createDraft("live"), tax: "abc" }, "live", 20), null);
  for (const target of [-1, 100, 150, NaN])
    assert.equal(P.suggestPrice(P.createDraft("live"), "live", target), null, String(target));
});
