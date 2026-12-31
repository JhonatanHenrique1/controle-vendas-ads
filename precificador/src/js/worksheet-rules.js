// Regras da planilha, sem tela: canais, avisos, comparação, cópia entre canais, metas de lucro e colagem.
(function (root) {
  "use strict";
  const P = root.Pricing;
  const fields = [
    "name",
    "pairs",
    "cost",
    "price",
    "originalPrice",
    "commission",
    "fixed",
    "tax",
    "ads",
    "adsPercent",
    "shipping",
    "affiliate",
    "coupon",
    "couponType",
    "couponFunded",
  ];
  // As abas são de cada cliente. Esconder uma aba não apaga preços, taxas nem rascunhos dela.
  // A aba Live mostra todas as linhas de live, também as de outros canais e as personalizadas.
  const CHANNELS = Object.freeze(
    [
      { id: "tiktok-live", mode: "live", label: "TikTok Live", title: "TikTok Shop Live", channel: "TikTok Live" },
      { id: "tiktok-shop", mode: "marketplace", label: "TikTok Shop", title: "TikTok Shop", channel: "TikTok Shop" },
      { id: "shopee", mode: "marketplace", label: "Shopee", title: "Shopee", channel: "Shopee" },
      {
        id: "mercado-livre-classico",
        mode: "marketplace",
        label: "ML Clássico",
        title: "Mercado Livre Clássico",
        channel: "Mercado Livre (Clássico)",
      },
      {
        id: "mercado-livre",
        mode: "marketplace",
        label: "ML Premium",
        title: "Mercado Livre Premium",
        channel: "Mercado Livre (Premium)",
      },
      { id: "shein", mode: "marketplace", label: "Shein", title: "Shein", channel: "Shein" },
    ].map(Object.freeze),
  );
  const DEFAULT_FIELDS = ["tax", "commission", "fixed", "affiliate"];
  const norm = value =>
    String(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  function enabledChannels(client) {
    if (!Array.isArray(client?.worksheetChannels)) return [...CHANNELS];
    const list = CHANNELS.filter(item => client.worksheetChannels.includes(item.id));
    return list.length ? list : [CHANNELS[0]];
  }
  function channelOf(draft, mode = "live") {
    if (mode !== "marketplace") return "tiktok-live";
    const preset = CHANNELS.find(item => item.mode === mode && item.id === draft?.preset);
    if (preset) return preset.id;
    const normalized = value =>
      norm(value || "")
        .replace(/[()]/g, "")
        .replace(/\s+/g, " ");
    const name = normalized(draft?.channel);
    return (
      CHANNELS.find(
        item =>
          item.mode === mode &&
          [item.channel, item.title, item.label, item.id].some(value => normalized(value) === name),
      )?.id || null
    );
  }
  const copy = value => P.clone(value);
  const included = item => item.worksheetSourceId === "new";
  const pick = draft =>
    Object.fromEntries(fields.filter(field => Object.hasOwn(draft, field)).map(field => [field, draft[field]]));
  function signature(item) {
    const text = JSON.stringify(item);
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return `${(hash >>> 0).toString(16)}:${text.length}`;
  }
  // Outra linha com os mesmos dados. `worksheetSourceId` mantém a posição dela na planilha.
  const copyItem = (item, id = P.uid()) => ({
    ...copy(item),
    id,
    productId: productIdentity(item),
    ...(included(item) ? { worksheetSourceId: "new" } : {}),
  });
  function duplicateClient(source, name, at = new Date().toISOString()) {
    const client = copy(source);
    client.id = P.uid();
    client.name = name.trim();
    for (const mode of ["live", "marketplace"]) {
      client[mode] = source[mode].map(item => ({ ...copyItem(item), updatedAt: at }));
    }
    return client;
  }
  function referencePrice(draft) {
    const value = P.parseBR(draft.originalPrice);
    if (value === null || value < 0) return null;
    const cents = P.toCents(value);
    return cents === null ? null : Number(cents);
  }
  function validate(draft, mode = "live") {
    const result = P.calculate(draft, mode);
    const errors = { ...result.errors };
    if (!draft.name.trim()) errors.name = "Informe o nome do produto.";
    if (draft.name.length > 100) errors.name = "Use até 100 caracteres no nome do produto.";
    if (P.pairsCount(draft) === null) errors.pairs = "Escolha de 1 a 4 pares.";
    if (!String(draft.cost ?? "").trim()) errors.cost = "Informe o custo total da venda.";
    if (
      draft.originalPrice !== undefined &&
      (typeof draft.originalPrice !== "string" || (draft.originalPrice.trim() && referencePrice(draft) === null))
    )
      errors.originalPrice = "Informe um preço original válido, como 99,90, ou deixe vazio.";
    return { result, errors, valid: result.valid && !Object.keys(errors).length };
  }
  const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
  const listed = names => (names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : names[0] || "");
  const RATE_NAMES = { tax: "alíquota", commission: "comissão", fixed: "taxa fixa", affiliate: "afiliado" };
  // Avisos que não impedem salvar e não mudam a conta. Frete e Ads em branco são comuns: ficam de fora.
  function rowHints(result) {
    const names = { commission: "comissão", fixed: "taxa fixa", tax: "imposto" };
    const blank = result.valid ? result.blankAsZero.filter(field => field in names) : [],
      hints = [];
    if (blank.length)
      hints.push(
        `${capital(listed(blank.map(field => names[field])))} em branco: ${blank.length === 1 ? "conta" : "contam"} como zero.`,
      );
    // Um preço digitado sem a vírgula fica pelo menos 10 vezes maior do que o certo.
    if (result.valid && result.price >= result.cost * 10) hints.push("Confira o preço: é mais de 10 vezes o custo.");
    if (result.valid && result.price < result.cost) hints.push("Confira o preço: está abaixo do custo.");
    return { blank, text: hints.join(" ") };
  }
  // O Ads em porcentagem só existe em backups importados e já entra na conta; aqui ele fica visível.
  function adsPercentNote(draft, mode) {
    const percent = mode === "marketplace" ? P.parseBR(draft.adsPercent) : null;
    return percent ? `+ ${P.rate(percent)} do preço` : "";
  }
  // O Ads realmente cobrado na venda, em reais, com a regra que o gerou: "R$ 6,00 · 5% do preço".
  function adsEffective(result) {
    if (!result || !result.valid || !(result.ads > 0) || !(result.price > 0)) return "";
    const percent = result.rates.adsPercent,
      fixed = result.adsFixed;
    if (percent > 0)
      return `${P.money(result.ads)} · ${fixed > 0 ? `${P.money(fixed)} + ` : ""}${P.rate(percent)} do preço`;
    return `${P.money(result.ads)} · ${P.pct((result.ads / result.price) * 100)} do preço`;
  }
  // Quanto de Ads a venda aguenta: até zerar o lucro (equilíbrio) e até a margem mínima (máximo).
  // Margem = lucro ÷ base de cálculo, como na planilha; o Ads atual sai da conta antes de medir.
  function adsRoom(result, target, pairs = 1) {
    if (!result || !result.valid || !(result.price > 0)) return null;
    const before = result.profit + result.ads,
      count = pairs > 0 ? pairs : 1;
    const piece = cents => ({
      cents,
      perPair: Math.floor(cents / count),
      percent: P.pct((cents / result.price) * 100),
    });
    const breakEven =
      before > 0 ? { ...piece(before), roas: `${P.formatBR(Math.ceil((result.price / before) * 100) / 100)}x` } : null;
    const kept =
      typeof target === "number" && Number.isFinite(target) ? Math.ceil((result.base * target) / 100 - 1e-9) : null;
    const max = kept === null ? null : { ...piece(Math.max(0, before - kept)), impossible: before - kept < 0, target };
    const state = result.ads > before || before <= 0 ? "loss" : max && result.ads > max.cents ? "aboveMax" : "within";
    return { current: result.ads, breakEven, max, state };
  }
  const EXAMPLE_ORIGIN = "exemplo do sistema";
  // De onde vem cada taxa, sem pontuação: quem monta a frase decide os pontos.
  function rateOrigins(preset, fields) {
    const origins = [
      ["deste cliente", []],
      ["padrão geral", []],
      [EXAMPLE_ORIGIN, []],
    ];
    for (const field of fields)
      origins[preset.clientRates?.[field] !== undefined ? 0 : preset.generalOwn ? 1 : 2][1].push(RATE_NAMES[field]);
    return origins.filter(([, names]) => names.length);
  }
  function defaultsOrigin(preset, fields) {
    return rateOrigins(preset, fields)
      .map(
        ([origin, names]) =>
          `${capital(listed(names))}: ${origin}${origin === EXAMPLE_ORIGIN ? ", confira no seu contrato" : ""}.`,
      )
      .join(" ");
  }
  function defaultsSummary(preset, fields) {
    return fields
      .map(field => {
        const number = P.parseBR(preset[field]);
        return `${RATE_NAMES[field]} ${number === null ? "em branco" : field === "fixed" ? P.money(Number(P.toCents(number))) : P.rate(number)}`;
      })
      .join(", ");
  }
  /** Taxas do destino na prévia da cópia. As frases são juntadas aqui, cada uma com um ponto só. */
  function copyDefaultsNote(preset, fields, ads = "") {
    const origins = rateOrigins(preset, fields);
    const example = origins.some(([origin]) => origin === EXAMPLE_ORIGIN);
    return (
      [
        capital(defaultsSummary(preset, fields)) + ads,
        ...origins.map(([origin, names]) => `${capital(listed(names))}: ${origin}`),
        example
          ? "Confira as taxas no contrato e revise o frete antes de salvar"
          : "Confira o frete e as taxas antes de salvar",
      ].join(". ") + "."
    );
  }
  const counted = (total, one, many, none) => (total === 0 ? none : `${total} ${total === 1 ? one : many}`);
  /** "4 rascunhos para criar · 1 produto ignorado", com o zero por extenso. */
  function copyCountText(create, skipped) {
    return `${counted(create, "rascunho", "rascunhos", "Nenhum rascunho")} para criar · ${counted(skipped, "produto ignorado", "produtos ignorados", "nenhum produto ignorado")}`;
  }
  /** Linha de contexto do relatório: cliente · canal · data e hora · quantidade de produtos. */
  const reportContext = (client, channel, when, total) =>
    `${client} · ${channel} · ${when} · ${counted(total, "produto", "produtos")}`;
  /** Rodapé do relatório interno: como o retorno, o lucro e a margem são contados. */
  // Coluna opcional sem valor em nenhuma linha sai do relatório: sobra largura para as que têm número.
  function reportColumns(headers, rows, blank) {
    const keep = headers.map((_, column) => !rows.length || !rows.every((_, row) => blank[row][column]));
    const only = list => list.filter((_, column) => keep[column]);
    return { headers: only(headers), rows: rows.map(only), hidden: headers.filter((_, column) => !keep[column]) };
  }
  const reportHiddenNote = hidden =>
    !hidden.length
      ? ""
      : ` ${hidden.length === 1 ? "Coluna" : "Colunas"} sem valor em nenhuma linha, fora da tabela: ${hidden.length === 1 ? hidden[0] : `${hidden.slice(0, -1).join(", ")} e ${hidden.at(-1)}`}.`;
  const reportNote = live =>
    `¹ Retorno antes do afiliado${live ? "" : ", já sem o frete"}. Lucro = retorno − afiliado − custo − Ads. Margem = lucro ÷ base de cálculo. Custo e preço são os totais da venda. Valores estimados por venda, com arredondamento em centavos.`;
  function copyPreviewLine(item) {
    const kit =
      item.kit === null || item.kit === undefined ? "Kit a revisar" : item.kit === 1 ? "1 par" : `${item.kit} pares`;
    const detail = item.skipped
      ? item.note
      : `${item.draft.price ? "Preço " + item.draft.price : "Preço em branco"}${item.note ? " · " + item.note : ""}`;
    return `${item.name} · ${kit} · ${detail}`;
  }
  // Precificações aceitas pelo backup que nenhuma aba mostra, como as do canal "Personalizado".
  const unplaced = client => client.marketplace.filter(item => !channelOf(item.draft, "marketplace"));
  function affiliateOffer(draft, mode = "live") {
    const check = validate(draft, mode);
    if (!check.valid) return null;
    const r = check.result;
    return {
      name: draft.name,
      pairs: P.pairsCount(draft),
      originalPrice: referencePrice(draft),
      price: r.price,
      coupon: r.coupon,
      customerPrice: r.customerPrice,
      affiliateRate: P.parseBR(draft.affiliate) ?? 0,
      affiliateValue: r.affiliate,
    };
  }
  const productIdentity = item =>
    typeof item.productId === "string" && item.productId.trim() && item.productId.length <= 256
      ? item.productId
      : item.id;

  function catalogRows(client) {
    return ["live", "marketplace"].flatMap(mode =>
      client[mode].map(item => ({
        item,
        mode,
        channel: channelOf(item.draft, mode),
        kit: P.pairsCount(item.draft),
      })),
    );
  }

  function compareChannels(client, id) {
    const all = catalogRows(client),
      source = all.find(row => row.item.id === id);
    if (!source || source.kit === null) return null;
    const identity = productIdentity(source.item);
    const sameKit = all.filter(row => row.kit === source.kit);
    const linked = sameKit.filter(row => productIdentity(row.item) === identity);
    const counts = new Map();
    for (const row of all) {
      const key = productIdentity(row.item);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const usedChannels = new Set(linked.map(row => row.channel));
    const sourceName = norm(source.item.draft.name);
    const candidates = sameKit
      .filter(row => row.channel && !usedChannels.has(row.channel) && counts.get(productIdentity(row.item)) === 1)
      .sort((a, b) => Number(norm(b.item.draft.name) === sourceName) - Number(norm(a.item.draft.name) === sourceName));
    const columns = linked.map(row => ({
      ...row,
      label: CHANNELS.find(channel => channel.id === row.channel)?.title || row.item.draft.channel || "Sem canal",
      result: P.calculate(row.item.draft, row.mode),
    }));
    return { source, columns, candidates };
  }

  /**
   * Destaques de "Comparar canais", um por coluna e por indicador. Resultado ausente fica `null` e não
   * disputa; com menos de dois válidos ninguém é destacado. O sinal do melhor valor decide o rótulo:
   * lucro, equilíbrio ou o menor prejuízo, que não é anunciado como lucro.
   */
  function comparisonHighlights(results) {
    const usable = result => result.valid && result.base > 0;
    const values = results.filter(usable);
    const bestProfit = result => values.length > 1 && values.every(other => result.profit >= other.profit);
    const bestMargin = result =>
      values.length > 1 &&
      values.every(other => BigInt(result.profit) * BigInt(other.base) >= BigInt(other.profit) * BigInt(result.base));
    const mark = (result, gain, loss) =>
      result.profit > 0
        ? { tone: "gain", label: gain }
        : result.profit < 0
          ? { tone: "loss", label: loss }
          : { tone: "even", label: "No equilíbrio" };
    return results.map(result =>
      usable(result)
        ? {
            profit: bestProfit(result) ? mark(result, "Maior lucro", "Menor prejuízo") : null,
            margin: bestMargin(result) ? mark(result, "Maior margem", "Margem menos negativa") : null,
          }
        : null,
    );
  }

  function linkChannelRow(client, sourceId, candidateId) {
    const review = compareChannels(client, sourceId);
    const candidate = review?.candidates.find(row => row.item.id === candidateId);
    if (!candidate) return false;
    candidate.item.productId = productIdentity(review.source.item);
    return true;
  }

  function orderPricingRows(rows, order) {
    if (order === "original") return rows;
    const desc = order.endsWith("-desc");
    const ranked = rows.map(row => ({ row, result: P.calculate(row.item.draft, row.mode) }));
    return ranked
      .sort((a, b) => {
        const x = a.result,
          y = b.result;
        const good = r => r.valid && r.base > 0;
        if (!good(x) || !good(y)) return Number(good(y)) - Number(good(x));
        const diff = order.startsWith("margin")
          ? BigInt(x.profit) * BigInt(y.base) - BigInt(y.profit) * BigInt(x.base)
          : BigInt(x.profit) - BigInt(y.profit);
        return (diff < 0n ? -1 : diff > 0n ? 1 : 0) * (desc ? -1 : 1);
      })
      .map(item => item.row);
  }

  /** Monta cópias sem alterar a origem nem gravar antes da revisão. */
  function planChannelCopies(rows, target, preset, priceChoice, existing, minMargin = null) {
    const mode = target.mode,
      productKey = (id, draft) => JSON.stringify([id, P.pairsCount(draft)]);
    const byProduct = new Set(existing.map(entry => productKey(entry.productId, entry.draft)));
    const byName = new Set(existing.map(entry => productKey(norm(entry.draft.name), entry.draft)));
    const rates = preset.clientRates;
    const ads = adsDefault(rates && (rates.ads !== undefined || rates.adsPercent !== undefined) ? rates : preset, mode);
    return rows.map(row => {
      const productId = productIdentity(row.item);
      const source = row.item.draft;
      const name = source.name;
      const kit = P.pairsCount(source);
      const productKeyHere = productKey(productId, source),
        nameKey = productKey(norm(name), source);
      if (byProduct.has(productKeyHere))
        return { name, kit, skipped: true, note: "Este modelo e kit já existem no destino." };
      if (byName.has(nameKey))
        return { name, kit, skipped: true, note: "O destino já tem uma linha com este nome e kit." };
      byProduct.add(productKeyHere);
      byName.add(nameKey);
      const draft = {
        ...P.createDraft(mode, true),
        name,
        pairs: source.pairs ?? "1",
        cost: source.cost ?? "",
        preset: target.id,
        channel: target.channel,
        commission: preset.commission ?? "",
        fixed: preset.fixed ?? "",
        tax: preset.tax ?? "",
        affiliate: P.usesAffiliate({ channel: target.channel }, mode) ? (preset.affiliate ?? "") : "",
        shipping: preset.shipping ?? "",
        ...ads,
      };
      let note = "";
      if (priceChoice === "keep") draft.price = source.price ?? "";
      else if (priceChoice === "margin") {
        const inOrigin = P.calculate(source, row.mode);
        const suggestion =
          inOrigin.valid && inOrigin.base > 0 && inOrigin.margin >= 0
            ? P.suggestPrice(draft, mode, inOrigin.margin)
            : null;
        if (
          suggestion?.result?.valid &&
          BigInt(suggestion.result.profit) * BigInt(inOrigin.base) >=
            BigInt(inOrigin.profit) * BigInt(suggestion.result.base)
        ) {
          draft.price = P.formatBR(suggestion.price / 100);
          if (suggestion.conservative) note = "Sugestão conservadora de preço. Confira antes de salvar.";
        } else note = "Margem sem sugestão segura. Preencha o preço.";
      } else if (priceChoice === "profit") {
        // Mesmo lucro líquido em reais: o preço sobe ou desce conforme as taxas do destino.
        const inOrigin = P.calculate(source, row.mode);
        if (!inOrigin.valid) note = "Origem incompleta. Preencha o preço.";
        else if (inOrigin.profit <= 0) note = "Prejuízo na origem: não há lucro para manter. Preencha o preço.";
        else {
          const found = priceForGoal({ ...draft, price: source.price || "1,00" }, mode, {
            kind: "profit",
            cents: inOrigin.profit,
          });
          if (found && !found.impossible) {
            draft.price = P.formatBR(found.price / 100);
            note = `Mesmo lucro da origem: ${P.money(found.result.profit)}, margem ${P.pct(found.result.margin)}.`;
          } else note = "Sem preço que mantenha o lucro com as taxas do destino. Preencha o preço.";
        }
      } else if (priceChoice === "minMargin") {
        if (typeof minMargin !== "number" || !Number.isFinite(minMargin))
          note = "Informe a margem mínima acima da planilha para usar esta sugestão.";
        else {
          const found = priceForGoal({ ...draft, price: source.price || "1,00" }, mode, {
            kind: "margin",
            value: minMargin,
          });
          if (found && !found.impossible) {
            draft.price = P.formatBR(found.price / 100);
            note = `Margem mínima de ${P.rate(minMargin)}: lucro ${P.money(found.result.profit)}.`;
          } else note = "As taxas do destino não deixam chegar à margem mínima. Preencha o preço.";
        }
      }
      return { name, kit, productId, draft, note };
    });
  }

  function prepare(store, ownerId, entries, at = new Date().toISOString()) {
    const next = copy(store);
    return prepareRows(next, ownerId, entries, at);
  }
  // Recebe somente uma cópia de trabalho. O chamador publica depois de validar o lote.
  function prepareRows(next, ownerId, entries, at) {
    const owner = next.clients.find(client => client.id === ownerId);
    if (!owner) return { ok: false, error: "Escolha novamente o cliente." };
    for (const entry of entries) {
      const mode = entry.mode === "marketplace" ? "marketplace" : "live";
      const list = owner[mode];
      const current = list.find(item => item.id === entry.id);
      if (entry.originalHash && (!current || signature(current) !== entry.originalHash))
        return {
          ok: false,
          error: "Uma precificação mudou em outra tela. Descarte a alteração dessa linha e confira os valores atuais.",
        };
      if (!entry.originalHash && current) return { ok: false, error: "A nova linha já foi salva. Reabra a planilha." };
      const draft = { ...(current?.draft || entry.base), ...entry.values };
      const check = validate(draft, mode);
      if (!check.valid)
        return {
          ok: false,
          error: `Revise “${draft.name || "Nova linha"}”. ${Object.values(check.errors)[0] || "Complete custo e preço."}`,
        };
      const updated = {
        ...(current || { id: entry.id, ...(mode === "live" ? { worksheetSourceId: "new" } : {}) }),
        draft,
        updatedAt: at,
      };
      if (!current && typeof entry.productId === "string" && entry.productId.trim() && entry.productId.length <= 256)
        updated.productId = entry.productId;
      if (current) list[list.indexOf(current)] = updated;
      else list.push(updated);
    }
    return { ok: true, store: next };
  }
  // Para onde vai o preço: as mesmas fatias de Pricing.breakdown, mais o lucro. No prejuízo as despesas
  // passam do preço; então as fatias são medidas contra o total das despesas.
  const SPLIT_LABELS = {
    cost: "Custo",
    platform: "Plataforma",
    tax: "Imposto",
    affiliate: "Afiliado",
    shipping: "Frete",
    ads: "Ads",
    coupon: "Cupom pela loja",
    profit: "Lucro",
  };
  function priceSplit(result) {
    const split = P.breakdown(result);
    if (!split) return null;
    const pieces = split.parts.map(part => ({ key: part.key, value: part.value }));
    if (split.profit > 0) pieces.push({ key: "profit", value: split.profit });
    const whole = pieces.reduce((sum, piece) => sum + piece.value, 0);
    return {
      price: split.price,
      loss: split.loss,
      pieces: pieces.map(piece => ({
        ...piece,
        label: SPLIT_LABELS[piece.key],
        share: whole ? piece.value / whole : 0,
      })),
    };
  }
  // Raio-X: a mesma conta, em fatias que somam 100% do preço de venda. No prejuízo não há fatia de lucro:
  // as despesas passam do preço e `lossStart` diz em que ponto da barra o preço acaba.
  const STACK_PARTS = [
    ["cost", "Custo do produto", ["cost"]],
    ["platform", "Comissão + taxa fixa", ["platform"]],
    ["tax", "Imposto", ["tax"]],
    ["delivery", "Frete e afiliado", ["shipping", "affiliate"]],
    ["ads", "Ads", ["ads"]],
    ["coupon", "Cupom pela loja", ["coupon"]],
  ];
  function priceStack(result) {
    const split = P.breakdown(result);
    if (!split || !(split.price > 0)) return null;
    const value = Object.fromEntries(split.parts.map(part => [part.key, part.value]));
    const parts = STACK_PARTS.map(([key, label, from]) => ({
      key,
      label,
      value: from.reduce((sum, name) => sum + (value[name] || 0), 0),
    })).filter(part => part.value > 0);
    if (split.profit > 0) parts.push({ key: "profit", label: "Lucro líquido", value: split.profit });
    const whole = parts.reduce((sum, part) => sum + part.value, 0);
    return {
      price: split.price,
      loss: split.loss,
      lossStart: split.loss && whole ? split.price / whole : 1,
      lossPercent: P.pct((split.loss / split.price) * 100),
      parts: parts.map(part => ({
        ...part,
        share: whole ? part.value / whole : 0,
        percent: P.pct((part.value / split.price) * 100),
      })),
    };
  }
  // Taxas que o modelo usa e que diferem dos Padrões do marketplace (comparadas como número, não como texto).
  const RATE_FIELDS = [
    ["commission", "comissão", "pct"],
    ["fixed", "taxa fixa", "money"],
    ["tax", "imposto", "pct"],
    ["affiliate", "afiliado", "pct"],
  ];
  // Ads do padrão para uma linha: só a forma escolhida (reais ou porcentagem); a outra fica zerada.
  function adsDefault(preset, mode) {
    const filled = value => String(value ?? "").trim() !== "";
    if (mode === "marketplace" && filled(preset.adsPercent)) return { ads: "0", adsPercent: String(preset.adsPercent) };
    if (filled(preset.ads))
      return mode === "marketplace" ? { ads: String(preset.ads), adsPercent: "" } : { ads: String(preset.ads) };
    return null;
  }
  function ownRates(draft, preset, mode) {
    const number = text => {
      const value = String(text ?? "").trim() ? P.parseBR(String(text)) : 0;
      return value === null ? NaN : value;
    };
    const comparable = (kind, n) => (kind === "money" && Number.isFinite(n) ? P.toCents(n) : n);
    const show = (kind, n) =>
      !Number.isFinite(n) ? "inválido" : kind === "money" ? P.money(Number(P.toCents(n))) : P.rate(n);
    const ads = adsDefault(preset, mode);
    const standard = { ...preset, ...ads };
    const fields = [...RATE_FIELDS, ["ads", "Ads por venda", "money"]];
    if (mode === "marketplace") fields.push(["adsPercent", "Ads em %", "pct"]);
    return fields.flatMap(([field, label, kind]) => {
      if (field === "affiliate" && !P.usesAffiliate(draft, mode)) return [];
      const actual = number(draft[field]),
        reference = number(standard[field]);
      const missing = !ads && (field === "ads" || field === "adsPercent");
      if (missing && !String(draft[field] ?? "").trim()) return [];
      if (!missing && comparable(kind, actual) === comparable(kind, reference)) return [];
      // Uma linha nova começa com zero em reais mesmo sem padrão.
      if (missing && actual === 0) return [];
      return [{ field, label, value: show(kind, actual), standard: missing ? null : show(kind, reference) }];
    });
  }
  function rateNotice(items) {
    const details = items.map(({ label, value, standard }) => {
      const title = label[0].toUpperCase() + label.slice(1);
      return standard === null ? `${title} ${value} · sem padrão` : `${title} ${value} ≠ padrão ${standard}`;
    });
    return { summary: details.length > 1 ? `${details.length} taxas para conferir` : details[0] || "", details };
  }
  // Margem mínima escolhida na tela. A conta é a da planilha; o preço é só uma sugestão, nada é gravado.
  function marginGoal(draft, mode, target, suggest = true) {
    if (target === null) return null;
    const result = P.calculate(draft, mode);
    if (!result.valid) return null;
    if (!result.base) return null;
    const { numerator, denominator } = P.fraction(target);
    const reaches = r => r.valid && r.base > 0 && BigInt(r.profit) * 100n * denominator >= numerator * BigInt(r.base);
    const below = !reaches(result);
    const found = below && suggest ? P.suggestPrice(draft, mode, target) : null;
    if (found && !found.impossible && !reaches(found.result)) return { below, price: null };
    return { below, price: found && !found.impossible ? found.price : null };
  }
  // Lucro ou margem desejada -> menor preço que chega lá, procurado com a própria conta da planilha.
  // O lucro só cresce com o preço; a busca termina conferindo o centavo achado e o anterior.
  const GOAL_CEILING = 100000000;
  // R$ 1 milhão
  function readGoal(text, kind) {
    const clean = String(text ?? "")
      .replace(/R\$|%/g, "")
      .trim();
    const number = clean ? P.parseBR(clean) : null;
    if (number === null || !Number.isFinite(number) || number < 0) return null;
    if (kind === "margin") return number < 100 ? { kind: "margin", value: number } : null;
    return { kind: "profit", cents: Math.round(number * 100) };
  }
  function priceForGoal(draft, mode, goal) {
    if (!goal || !P.calculate(draft, mode).valid) return null;
    const at = cents => P.calculate({ ...draft, price: P.formatBR(cents / 100) }, mode);
    const reaches = r =>
      r.valid && (goal.kind === "profit" ? r.profit >= goal.cents : r.profit * 100 >= goal.value * r.base - 1e-9);
    if (!reaches(at(GOAL_CEILING))) return { impossible: true };
    let low = 0,
      high = GOAL_CEILING;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (reaches(at(middle))) high = middle;
      else low = middle;
    }
    let steps = 0;
    while (high > 1 && reaches(at(high - 1)) && steps++ < 200) high--;
    return { impossible: false, price: high, result: at(high) };
  }
  function goalLabel(goal) {
    return goal.kind === "profit" ? `lucro ${P.money(goal.cents)}` : `margem ${P.pct(goal.value)}`;
  }
  // Células coladas juntas: o campo tiraria a quebra ou o espaço e leria 50 e 60 como 5060.
  const severalNumbers = text => /\d\s*[\r\n\t]\s*\D{0,4}\d/.test(String(text).trim());
  // Tabela copiada do Excel ou do Planilhas: linhas por quebra, colunas por tabulação.
  const PASTE_LIMIT = 200;
  const FIELD_NAMES = {
    name: "Produto",
    cost: "Custo",
    price: "Preço",
    originalPrice: "Preço original",
    commission: "Comissão",
    fixed: "Taxa fixa",
    tax: "Imposto",
    ads: "Ads",
    shipping: "Frete",
    affiliate: "Afiliado",
  };
  function pastedGrid(text) {
    const grid = String(text ?? "")
      .replace(/\r\n?/g, "\n")
      .replace(/\n+$/, "")
      .split("\n")
      .map(line => line.split("\t").map(cell => cell.trim()));
    return grid.flat().filter(Boolean).length > 1 ? grid : null;
  }
  const numberText = cell => cell.replace(/^R\$\s*/i, "").replace(/\s*%$/, "");
  /** O que a colagem mudaria a partir de uma célula. Só responde: ou tudo pode entrar, ou nada entra. */
  function planPaste(grid, { fields: columns, available }) {
    const refuse = why => ({ ok: false, error: `${why} Nada foi colado.` });
    const width = Math.max(...grid.map(cells => cells.findLastIndex(Boolean) + 1));
    if (width > columns.length)
      return refuse(
        `O que foi copiado tem ${width} colunas e só há ${columns.length} a partir desta. Use Todas as colunas ou copie menos.`,
      );
    const isNumber = cell => P.parseBR(numberText(cell)) !== null;
    const titles = grid[0].filter((cell, index) => cell && columns[index] !== "name");
    const rows = grid.length > 1 && titles.length && !titles.some(isNumber) ? grid.slice(1) : grid;
    if (rows.length > PASTE_LIMIT) return refuse(`Cole até ${PASTE_LIMIT} linhas por vez.`);
    if (rows.length > available && columns[0] !== "name")
      return refuse(
        `Há ${rows.length} linhas copiadas e só ${available} ${available === 1 ? "produto" : "produtos"} a partir desta. Para criar linhas novas, cole a partir da coluna Produto.`,
      );
    const planned = [];
    for (const [index, cells] of rows.entries()) {
      const values = [];
      for (const [column, cell] of cells.entries()) {
        if (!cell) continue;
        const field = columns[column],
          value = field === "name" ? cell : numberText(cell);
        const where = `Linha ${index + 1}, ${FIELD_NAMES[field] || field}:`;
        if (field !== "name" && !isNumber(cell)) return refuse(`${where} “${cell.slice(0, 30)}” não é um número.`);
        if (value.length > (field === "name" ? 100 : 24)) return refuse(`${where} o texto é comprido demais.`);
        values.push({ field, value });
      }
      planned.push(values);
    }
    return { ok: true, rows: planned, created: Math.max(0, rows.length - available) };
  }

  root.PricingRules = {
    CHANNELS,
    DEFAULT_FIELDS,
    fields,
    norm,
    copy,
    pick,
    capital,
    enabledChannels,
    channelOf,
    included,
    signature,
    copyItem,
    duplicateClient,
    referencePrice,
    validate,
    rowHints,
    adsPercentNote,
    adsEffective,
    adsRoom,
    defaultsOrigin,
    defaultsSummary,
    copyDefaultsNote,
    copyCountText,
    copyPreviewLine,
    reportContext,
    reportColumns,
    reportHiddenNote,
    reportNote,
    unplaced,
    affiliateOffer,
    productIdentity,
    compareChannels,
    comparisonHighlights,
    linkChannelRow,
    orderPricingRows,
    planChannelCopies,
    prepare,
    prepareRows,
    priceSplit,
    priceStack,
    adsDefault,
    ownRates,
    rateNotice,
    marginGoal,
    readGoal,
    priceForGoal,
    goalLabel,
    severalNumbers,
    pastedGrid,
    planPaste,
  };
  if (typeof module === "object" && module.exports) module.exports = root.PricingRules;
})(globalThis);
