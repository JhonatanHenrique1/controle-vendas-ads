(function (root, factory) {
  "use strict";
  const api = factory(root);
  root.Pricing = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis, function (root) {
  "use strict";

  const numberFormat = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const currencyFormat = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const percentFormat = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const rateFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
  // Cobranças que valem zero quando ficam em branco, na ordem da tela.
  const chargeOrder = ["commission", "fixed", "tax", "affiliate", "shipping", "ads"];
  const maxCents = BigInt(Number.MAX_SAFE_INTEGER);
  const currencyKeys = [
    "cost",
    "price",
    "coupon",
    "customerPrice",
    "base",
    "commission",
    "fixed",
    "platform",
    "tax",
    "affiliate",
    "shipping",
    "ads",
    "returnValue",
    "profit",
  ];
  let serial = 0;

  function isBlank(value) {
    return value == null || (typeof value === "string" && value.trim() === "");
  }

  function parseBR(value) {
    if (isBlank(value)) return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value !== "string") return null;
    let text = value
      .trim()
      .replace(/^R\$\s*/i, "")
      .replace(/[\s\u00a0\u202f]/g, "");
    if (text.includes(",")) {
      if (!/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+),\d+$/.test(text)) return null;
      text = text.replace(/\./g, "").replace(",", ".");
    } else if (/^[+-]?\d{1,3}(?:\.\d{3})+$/.test(text)) {
      text = text.replace(/\./g, "");
    } else if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
      return null;
    }
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  }

  function money(cents) {
    return typeof cents === "number" && Number.isSafeInteger(cents) ? currencyFormat.format(cents / 100) : "—";
  }

  function formatBR(number) {
    return typeof number === "number" && Number.isFinite(number) ? numberFormat.format(number) : "—";
  }

  function pct(number) {
    return typeof number === "number" && Number.isFinite(number) ? percentFormat.format(number) + "%" : "—";
  }

  // A typed rate exactly as used in the calculation: 6 -> "6%", 6.5 -> "6,5%".
  function rate(number) {
    return typeof number === "number" && Number.isFinite(number) ? rateFormat.format(number) + "%" : "—";
  }

  function uid() {
    if (root.crypto && typeof root.crypto.randomUUID === "function") return root.crypto.randomUUID();
    serial += 1;
    return (
      "item-" + Date.now().toString(36) + "-" + serial.toString(36) + "-" + Math.random().toString(36).slice(2, 10)
    );
  }

  function clone(object) {
    return JSON.parse(JSON.stringify(object));
  }

  function placeholder(color) {
    const fill = typeof color === "string" && /^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(color) ? color : "#d8c4ae";
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480" role="img" aria-labelledby="title">' +
      '<title id="title">Ilustração de tênis — imagem de exemplo</title>' +
      '<defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#f8f6f1"/><stop offset="1" stop-color="#e8e4db"/></linearGradient>' +
      '<linearGradient id="upper" x2="0.3" y2="1"><stop stop-color="#fffefa"/><stop offset="1" stop-color="#dfdcd3"/></linearGradient></defs>' +
      '<rect width="640" height="480" rx="32" fill="url(#bg)"/>' +
      '<ellipse cx="328" cy="356" rx="215" ry="24" fill="#aaa391" opacity=".22"/>' +
      '<g transform="rotate(-12 320 280)"><path d="M104 289c7-31 26-57 48-83l43-51 53 16 41 59 48 27 103 31 73 7c29 3 49 19 48 43-2 26-29 39-68 40H159c-47 0-71-18-67-43z" fill="url(#upper)" stroke="#bcb8ac" stroke-width="3"/>' +
      '<path d="m148 213 45-49 36 16-15 83-62 36-40-11z" fill="' +
      fill +
      '"/>' +
      '<path d="m243 207 44 43 52 27-43 37-64-19-20-35z" fill="' +
      fill +
      '" opacity=".9"/>' +
      '<path d="m331 286 83 21 75 4c21 1 37 9 44 21l-128 7-99-20z" fill="#f4f2eb"/>' +
      '<path d="M94 324c17 15 46 20 78 20h341c20 0 38-5 48-15v15c-6 24-31 34-68 34H159c-43 0-67-17-67-40z" fill="#fffdf7" stroke="#bcb8ac" stroke-width="3"/>' +
      '<path d="M116 359h408" stroke="#c7c3b8" stroke-width="4" stroke-linecap="round"/>' +
      '<path d="m219 210 51 21m-47-5 60 24m-52-4 65 25m-56-4 65 24" stroke="#fefdf8" stroke-width="11" stroke-linecap="round"/>' +
      '<path d="m169 205 22-25 24 11" fill="none" stroke="#fffdf7" stroke-width="10" stroke-linecap="round"/>' +
      '<path d="m359 309 51 14" stroke="#bbb4a4" stroke-width="4" stroke-linecap="round"/></g></svg>';
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
  }

  // Taxas de exemplo, editáveis. Não são tabelas oficiais nem atuais.
  const presets = {
    live: [
      {
        id: "tiktok-live",
        label: "TikTok Live",
        channel: "TikTok Live",
        commission: "6,00",
        fixed: "4,00",
        tax: "8,00",
        affiliate: "6,00",
      },
      {
        id: "shopee-live",
        label: "Shopee",
        channel: "Shopee",
        commission: "14,00",
        fixed: "4,00",
        tax: "6,00",
        affiliate: "5,00",
      },
      {
        id: "mercado-livre-live",
        label: "Mercado Livre",
        channel: "Mercado Livre",
        commission: "16,00",
        fixed: "6,00",
        tax: "6,00",
        affiliate: "5,00",
      },
      {
        id: "shein-live",
        label: "Shein",
        channel: "Shein",
        commission: "12,00",
        fixed: "0,00",
        tax: "6,00",
        affiliate: "5,00",
      },
      {
        id: "live-custom",
        label: "Personalizado",
        channel: "Personalizado",
        commission: "0,00",
        fixed: "0,00",
        tax: "0,00",
        affiliate: "0,00",
      },
    ],
    marketplace: [
      {
        id: "mercado-livre",
        label: "ML Premium",
        channel: "Mercado Livre (Premium)",
        commission: "16,00",
        fixed: "6,00",
        tax: "6,00",
        affiliate: "0,00",
      },
      {
        id: "mercado-livre-classico",
        label: "ML Clássico",
        channel: "Mercado Livre (Clássico)",
        commission: "12,00",
        fixed: "6,00",
        tax: "6,00",
        affiliate: "0,00",
      },
      {
        id: "shopee",
        label: "Shopee",
        channel: "Shopee",
        commission: "14,00",
        fixed: "4,00",
        tax: "6,00",
        affiliate: "0,00",
      },
      {
        id: "shein",
        label: "Shein",
        channel: "Shein",
        commission: "12,00",
        fixed: "0,00",
        tax: "6,00",
        affiliate: "0,00",
      },
      // Vitrine do TikTok Shop, fora da live.
      {
        id: "tiktok-shop",
        label: "TikTok Shop",
        channel: "TikTok Shop",
        commission: "6,00",
        fixed: "4,00",
        tax: "6,00",
        affiliate: "0,00",
      },
      {
        id: "marketplace-custom",
        label: "Personalizado",
        channel: "Personalizado",
        commission: "0,00",
        fixed: "0,00",
        tax: "0,00",
        affiliate: "0,00",
      },
    ],
  };

  function createDraft(mode, blank) {
    const live = mode !== "marketplace";
    const preset = presets[live ? "live" : "marketplace"][0];
    return {
      name: blank ? "" : "Tênis Urban Off White",
      image: blank ? "" : placeholder("#d4c5b2"),
      channel: preset.channel,
      preset: preset.id,
      cost: blank ? "" : "55,00",
      price: blank ? "" : live ? "120,00" : "140,00",
      commission: preset.commission,
      fixed: preset.fixed,
      tax: preset.tax,
      // Uma precificação nova não traz Ads, frete nem cupom que ninguém digitou: em branco vale zero e
      // a tela avisa. Até a pessoa escolher, a loja paga o cupom, para o lucro não parecer maior.
      ads: blank ? "" : live ? "12,00" : "10,00",
      affiliate: preset.affiliate,
      shipping: blank ? "" : live ? "0,00" : "19,90",
      couponType: "percent",
      coupon: blank ? "" : live ? "10,00" : "0,00",
      couponFunded: blank ? false : live,
    };
  }

  // Fração decimal e BigInt mantêm exato o arredondamento em centavos, inclusive em 10,075.
  function fraction(number) {
    const parts = number.toString().toLowerCase().split("e");
    const mantissa = parts[0];
    const decimals = (mantissa.split(".")[1] || "").length;
    const scale = decimals - Number(parts[1] || 0);
    let numerator = BigInt(mantissa.replace(".", ""));
    let denominator = 1n;
    if (scale > 0) denominator = 10n ** BigInt(scale);
    if (scale < 0) numerator *= 10n ** BigInt(-scale);
    return { numerator: numerator, denominator: denominator };
  }

  function roundedDivision(numerator, denominator) {
    return (numerator + denominator / 2n) / denominator;
  }

  function toCents(number) {
    const decimal = fraction(number);
    const cents = roundedDivision(decimal.numerator * 100n, decimal.denominator);
    return cents <= maxCents ? cents : null;
  }

  function percentage(cents, rate) {
    const decimal = fraction(rate);
    return roundedDivision(cents * decimal.numerator, decimal.denominator * 100n);
  }

  function invalid(errors, blankAsZero, customerOffer) {
    const result = {
      valid: false,
      errors: errors,
      margin: null,
      markup: null,
      profitOnCost: null,
      rates: null,
      blankAsZero: blankAsZero || [],
    };
    currencyKeys.forEach(function (key) {
      result[key] = null;
    });
    if (customerOffer) result.customerOffer = customerOffer;
    return result;
  }

  // Só a live e o TikTok Shop pagam afiliado. Nos outros canais a taxa não entra na conta, mesmo que
  // um rascunho antigo tenha uma guardada.
  function usesAffiliate(draft, mode) {
    return mode !== "marketplace" || draft?.channel === "TikTok Shop" || draft?.partnerCommission === true;
  }

  function calculate(draft, mode) {
    draft = draft || {};
    const live = mode !== "marketplace";
    const errors = {};
    const amounts = {};
    const rates = {};
    const labels = {
      price: "preço de venda",
      fixed: "taxa fixa",
      ads: "anúncios",
      shipping: "frete",
      commission: "comissão",
      tax: "imposto",
      affiliate: "afiliados",
      adsPercent: "Ads em porcentagem",
      coupon: "cupom",
    };
    const examples = {
      fixed: "4,00",
      ads: "12,00",
      shipping: "19,90",
      commission: "6,5",
      tax: "8",
      affiliate: "5",
      adsPercent: "5",
    };
    const blanks = [];

    ["cost", "price", "fixed", "ads", "shipping"].forEach(function (key) {
      if (live && key === "shipping") {
        amounts.shipping = 0n;
        return;
      }
      const blank = isBlank(draft[key]);
      const optional = key !== "cost" && key !== "price";
      if (blank && optional) blanks.push(key);
      const number = blank && optional ? 0 : parseBR(draft[key]);
      const cents = number != null && number >= 0 ? toCents(number) : null;
      if (key === "cost" && (cents == null || cents <= 0n)) {
        if (!isBlank(draft.price) || !blank)
          errors.cost = "Informe um custo maior que zero para calcular o lucro (ex.: 55,00)";
      } else if (key === "price" && (cents == null || cents <= 0n)) {
        errors.price = "Informe um preço de venda maior que zero (ex.: 120,00)";
      } else if (cents == null) {
        errors[key] = "Informe um valor válido e não negativo para " + labels[key] + " (ex.: " + examples[key] + ")";
      }
      amounts[key] = cents;
    });

    ["commission", "tax", "affiliate", "adsPercent"].forEach(function (key) {
      if (key === "adsPercent" && (live || isBlank(draft.adsPercent))) {
        rates.adsPercent = 0;
        return;
      }
      if (!usesAffiliate(draft, mode) && key === "affiliate") {
        rates.affiliate = 0;
        return;
      }
      if (isBlank(draft[key])) blanks.push(key);
      const number = isBlank(draft[key]) ? 0 : parseBR(draft[key]);
      if (number == null || number < 0 || number > 100)
        errors[key] = "Informe um percentual de 0 a 100 para " + labels[key] + " (ex.: " + examples[key] + ")";
      rates[key] = number;
    });
    const blankAsZero = chargeOrder.filter(function (key) {
      return blanks.includes(key);
    });

    const couponNumber = !live || isBlank(draft.coupon) ? 0 : parseBR(draft.coupon);
    const couponType = live ? draft.couponType || "percent" : "percent";
    if (couponType !== "percent" && couponType !== "fixed") errors.coupon = "Escolha um tipo de cupom válido";
    if (couponNumber == null || couponNumber < 0 || (couponType === "percent" && couponNumber > 100)) {
      errors.coupon =
        couponType === "percent"
          ? "Informe um percentual de 0 a 100 para cupom (ex.: 10)"
          : "Informe um valor válido e não negativo para cupom (ex.: 12,00)";
    }
    let coupon = null;
    if (amounts.price != null && amounts.price > 0n && !errors.coupon) {
      coupon = couponType === "percent" ? percentage(amounts.price, couponNumber) : toCents(couponNumber);
      if (coupon == null || coupon > amounts.price) {
        errors.coupon = "O cupom não pode ser maior que o preço de venda";
        coupon = null;
      }
    }
    const customerPrice = coupon == null ? null : amounts.price - coupon;
    const couponRate = couponType === "percent" ? couponNumber : null;
    const customerOffer =
      live && customerPrice != null
        ? {
            price: Number(amounts.price),
            coupon: Number(coupon),
            customerPrice: Number(customerPrice),
            couponRate,
          }
        : null;
    if (Object.keys(errors).length || amounts.cost == null || customerPrice == null) {
      return invalid(errors, blankAsZero, customerOffer);
    }
    const base = !live || draft.couponFunded === true ? amounts.price : customerPrice;
    const commission = percentage(base, rates.commission);
    const tax = percentage(base, rates.tax);
    const affiliate = percentage(base, rates.affiliate);
    const platform = commission + amounts.fixed;
    const returnValue = base - platform - tax - affiliate - amounts.shipping;
    const adsFixed = amounts.ads;
    amounts.ads += percentage(base, rates.adsPercent);
    const profit = returnValue - amounts.cost - amounts.ads;
    const values = Object.assign({}, amounts, {
      coupon: coupon,
      customerPrice: customerPrice,
      base: base,
      commission: commission,
      tax: tax,
      affiliate: affiliate,
      platform: platform,
      returnValue: returnValue,
      profit: profit,
    });
    if (
      currencyKeys.some(function (key) {
        return values[key] > maxCents || values[key] < -maxCents;
      })
    ) {
      return invalid({ price: "Os valores informados excedem o limite seguro de cálculo" }, blankAsZero, customerOffer);
    }
    const result = {
      valid: true,
      adsFixed: Number(adsFixed),
      errors: {},
      blankAsZero: blankAsZero,
      rates: {
        commission: rates.commission,
        tax: rates.tax,
        affiliate: rates.affiliate,
        adsPercent: rates.adsPercent,
        coupon: couponRate,
      },
    };
    currencyKeys.forEach(function (key) {
      result[key] = Number(values[key]);
    });
    result.margin = base > 0n ? (result.profit / Number(base)) * 100 : null;
    // O markup compara o preço que serve de base às taxas com o custo; o lucro sobre o custo usa o lucro final.
    result.markup = (Number(base - amounts.cost) / Number(amounts.cost)) * 100;
    result.profitOnCost = (result.profit / Number(amounts.cost)) * 100;
    return result;
  }

  // Para onde vai o preço cheio, em centavos. Partes mais lucro dão exatamente o preço; com prejuízo, as
  // partes passam do preço e `loss` diz quanto.
  function breakdown(result) {
    if (!result || !result.valid) return null;
    const parts = [
      { key: "cost", value: result.cost },
      { key: "platform", value: result.platform },
      { key: "tax", value: result.tax },
      { key: "affiliate", value: result.affiliate },
      { key: "shipping", value: result.shipping },
      { key: "ads", value: result.ads },
      { key: "coupon", value: result.price - result.base },
    ].filter(function (part) {
      return part.value > 0;
    });
    const charges = parts.reduce(function (sum, part) {
      return sum + part.value;
    }, 0);
    return {
      price: result.price,
      parts: parts,
      charges: charges,
      profit: result.profit,
      loss: result.profit < 0 ? -result.profit : 0,
    };
  }

  // Lowest full price (before the coupon, in cents) whose margin reaches `target` percent (0 = no loss).
  // Estima pelas taxas e depois confere cada centavo com calculate(): a resposta atinge a meta e um centavo
  // a menos não atinge. Devolve null se os outros campos são inválidos e { impossible: true } quando as
  // taxas e o cupom já levam toda a margem.
  function suggestPrice(draft, mode, target) {
    if (typeof target !== "number" || !Number.isFinite(target) || target < 0 || target >= 100) return null;
    const live = mode !== "marketplace";
    if (!live && !isBlank(draft.adsPercent) && root.PricingReverse)
      return root.PricingReverse.solve(draft, { kind: "margin", value: target });
    const at = function (cents) {
      return calculate(Object.assign({}, draft, { price: formatBR(cents / 100) }), mode);
    };
    const reaches = function (result) {
      return result.valid && result.profit * 100 >= target * result.base - 1e-9;
    };
    const probe = at(100000);
    if (!probe.valid) return null;
    const funded = !live || draft.couponFunded === true;
    const percentCoupon = live && probe.rates.coupon != null ? probe.rates.coupon / 100 : 0;
    const fixedCoupon = live && probe.rates.coupon == null ? probe.coupon : 0;
    const rates = (probe.rates.commission + probe.rates.tax + probe.rates.affiliate) / 100;
    const share = 1 - rates - target / 100;
    if (share <= 0 || (!funded && percentCoupon >= 1)) return { impossible: true };
    const charges = probe.fixed + probe.shipping + probe.cost + probe.ads;
    const base = charges / share;
    let price = Math.max(1, Math.ceil(funded ? base : percentCoupon ? base / (1 - percentCoupon) : base + fixedCoupon));
    const limit = 100000000000; // R$ 1 bilhão
    if (price > limit) return { impossible: true };
    let steps = 0;
    while (!reaches(at(price)) && steps < 5000) {
      price++;
      steps++;
    }
    if (!reaches(at(price))) return { impossible: true };
    while (price > 1 && reaches(at(price - 1)) && steps < 10000) {
      price--;
      steps++;
    }
    return { impossible: false, price: price, result: at(price) };
  }

  function seedStore() {
    const now = new Date().toISOString();
    function item(mode, options) {
      return { id: uid(), updatedAt: now, draft: Object.assign(createDraft(mode), options || {}) };
    }
    const clients = [
      {
        id: uid(),
        name: "Calçados Aurora",
        live: [
          item("live"),
          item("live", {
            name: "Tênis Casual Areia",
            image: placeholder("#be9d7d"),
            cost: "62,00",
            price: "139,90",
            ads: "10,00",
          }),
        ],
        marketplace: [
          item("marketplace"),
          item("marketplace", {
            name: "Tênis Casual Areia",
            image: placeholder("#be9d7d"),
            cost: "62,00",
            price: "159,90",
            shipping: "22,00",
          }),
        ],
      },
      {
        id: uid(),
        name: "Passo Leve",
        live: [
          item("live", {
            name: "Tênis Essencial Branco",
            image: placeholder("#cbd0d2"),
            cost: "48,00",
            price: "109,90",
          }),
          item("live", { name: "Tênis Street Oliva", image: placeholder("#899586"), cost: "70,00", price: "159,90" }),
        ],
        marketplace: [
          item("marketplace", {
            name: "Tênis Essencial Branco",
            image: placeholder("#cbd0d2"),
            cost: "48,00",
            price: "129,90",
          }),
          item("marketplace", {
            name: "Tênis Street Oliva",
            image: placeholder("#899586"),
            cost: "70,00",
            price: "179,90",
            shipping: "24,90",
          }),
        ],
      },
    ];
    return { version: 1, activeClientId: clients[0].id, clients: clients };
  }

  return {
    fraction,
    toCents,
    parseBR: parseBR,
    money: money,
    pct: pct,
    rate: rate,
    formatBR: formatBR,
    uid: uid,
    clone: clone,
    placeholder: placeholder,
    presets: presets,
    createDraft: createDraft,
    seedStore: seedStore,
    usesAffiliate: usesAffiliate,
    calculate: calculate,
    breakdown: breakdown,
    suggestPrice: suggestPrice,
  };
});
