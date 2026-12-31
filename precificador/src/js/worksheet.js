(function (root) {
  "use strict";
  const P = root.Pricing;
  const {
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
  } = root.PricingRules;
  const esc = value =>
    String(value ?? "").replace(
      /[&<>"']/g,
      char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
    );
  function adsRoomHtml(room, pairs) {
    const each = pairs > 1,
      value = part =>
        `${P.money(each ? part.perPair : part.cents)}${each ? " por par" : ""} · ${part.percent} do preço`;
    const lines = [];
    if (room.max)
      lines.push(
        room.max.impossible
          ? `<li><span>Ads máximo para a margem de ${P.rate(room.max.target)}</span><b class="ws-room-bad">sem espaço: a margem não fecha nem sem Ads</b></li>`
          : `<li><span>Ads máximo para a margem de ${P.rate(room.max.target)}</span><b>${value(room.max)}</b></li>`,
      );
    else
      lines.push(
        '<li><span>Ads máximo</span><b class="ws-room-muted">informe a margem mínima acima da planilha</b></li>',
      );
    lines.push(
      room.breakEven
        ? `<li><span>Ads de equilíbrio (lucro zero)</span><b>${value(room.breakEven)} · retorno mínimo ${room.breakEven.roas}</b></li>`
        : '<li><span>Ads de equilíbrio (lucro zero)</span><b class="ws-room-bad">a venda já dá prejuízo sem Ads</b></li>',
    );
    const verdict = {
      within: "O Ads atual cabe na conta.",
      aboveMax: "O Ads atual passa do máximo: a margem fica abaixo da mínima.",
      loss: "O Ads atual passa do equilíbrio: a venda dá prejuízo.",
    }[room.state];
    return `<div class="ws-room ws-room-${room.state}"><p class="ws-room-title">Quanto dá para gastar em Ads</p><ul>${lines.join("")}</ul>
      <p class="ws-room-now">Hoje: ${P.money(each ? Math.floor(room.current / pairs) : room.current)}${each ? " por par" : ""}. ${verdict}</p></div>`;
  }
  function comparisonTable(columns) {
    const marks = comparisonHighlights(columns.map(column => column.result));
    const rows = [
      ["Preço", r => P.money(r.price)],
      ["Lucro", r => P.money(r.profit), "profit"],
      ["Margem", r => P.pct(r.margin), "margin"],
    ];
    return (
      `<thead><tr><th scope="col">Indicador</th>${columns.map(row => `<th scope="col">${esc(row.label)}</th>`).join("")}</tr></thead><tbody>` +
      rows
        .map(
          ([label, format, key]) =>
            `<tr><th scope="row">${label}</th>${columns
              .map(({ result }, index) => {
                if (!marks[index]) return "<td>—</td>";
                const text = format(result),
                  best = key && marks[index][key];
                if (best)
                  return `<td class="ws-compare-best ws-compare-${best.tone}"><strong>${text}</strong><small>${best.label}</small></td>`;
                return key && result.profit < 0 ? `<td class="ws-compare-negative">${text}</td>` : `<td>${text}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("") +
      "</tbody>"
    );
  }

  // Larguras da planilha no worksheet.css: colunas do meio de 127 px e Lucro + Margem fixos (254 px).
  // Abaixo de 108 px os títulos ganham uma linha e o cabeçalho cresce; "R$ 1.234.567,89" pede 107 px.
  const COLUMN = 127,
    COLUMN_MIN = 112,
    FIXED_RIGHT = 254;
  /**
   * Larguras para a faixa livre entre Produto e Lucro mostrar só colunas inteiras: sem isso, a coluna da
   * borda fica com os últimos dígitos debaixo do Lucro fixo. `reserve` é a barra vertical quando ela não
   * está à vista: reservá-la mantém as mesmas colunas quando a barra aparece e nunca alarga o Produto.
   * `null`: nada a ajustar. `loose`: não cabe uma coluna inteira, e Lucro e Margem deixam de ficar fixos.
   */
  function fitColumns({ width, reserve = 0, product, count }) {
    if (![width, reserve, product, count].every(Number.isFinite) || width <= 0 || count < 1) return null;
    const free = width - reserve - product - FIXED_RIGHT;
    if (count * COLUMN <= free) return null;
    const shown = Math.min(count, Math.floor(free / COLUMN_MIN));
    if (shown < 1) return { loose: true };
    const column = Math.min(COLUMN, Math.floor(free / shown));
    return { loose: false, shown, column, product: width - FIXED_RIGHT - shown * column };
  }

  /** Rolagem lateral alinhada ao começo da coluna mais próxima, sem passar do fim. */
  function alignedScroll(left, column, max) {
    const from = Number.isFinite(left) ? left : 0;
    if (typeof column !== "number" || !(column > 0)) return from;
    const target = Math.round(from / column) * column;
    return Number.isFinite(max) ? Math.min(Math.max(0, max), target) : target;
  }

  const pending = new Map();
  const selection = new Set();
  let selectionOwner = null;
  const KEY = "precificador-rapido.planilha-live.v1";
  let copying = null,
    comparing = null,
    sortOrder = "original",
    belowOnly = false;
  let channel = "tiktok-live",
    defaultsKey = "",
    defaultsDirty = false;
  const current = () => CHANNELS.find(item => item.id === channel);
  const modeNow = () => current().mode;
  let api,
    search = "",
    loadDone = false,
    saveFailed = false,
    draftText = null;
  let channelsOwner = null,
    channelsReturnToTab = false;
  let reportReturnTitle = null;
  const expanded = new Set();
  const opened = new Set();
  const goals = new Map();
  let lastRow = null; // última linha mexida, para voltar a ela ao sair de Todas as colunas
  const $ = id => document.getElementById(id);
  const bucket = id => {
    if (!pending.has(id)) pending.set(id, new Map());
    return pending.get(id);
  };
  const hasPending = id => {
    restore();
    return Boolean(pending.get(id)?.size);
  };
  const pendingAny = () => {
    restore();
    return [...pending.values()].some(rows => rows.size);
  };
  const hasUnstoredDrafts = () => pendingAny() && saveFailed;
  function restore() {
    if (loadDone) return;
    loadDone = true;
    try {
      draftText = localStorage.getItem(KEY);
      const raw = JSON.parse(draftText || "null");
      if (raw?.version !== 1 || !Array.isArray(raw.clients)) return;
      for (const [id, entries] of raw.clients) {
        if (typeof id !== "string" || !Array.isArray(entries)) continue;
        for (const entry of entries) {
          if (!entry || typeof entry.id !== "string" || !entry.values || typeof entry.values !== "object") continue;
          if (entry.originalHash !== null && typeof entry.originalHash !== "string") continue;
          if (!entry.originalHash && !entry.base) continue;
          const values = pick(entry.values);
          if (
            fields.some(
              field =>
                field in values &&
                (field === "couponFunded"
                  ? typeof values[field] !== "boolean"
                  : typeof values[field] !== "string" || values[field].length > 200),
            )
          )
            continue;
          bucket(id).set(entry.id, { ...entry, values });
        }
      }
    } catch (_) {
      saveFailed = true;
    }
  }
  function persist() {
    if (!loadDone) return true;
    try {
      if (localStorage.getItem(KEY) !== draftText) throw Error("O rascunho mudou em outra janela.");
      const clients = [...pending].filter(([, rows]) => rows.size).map(([id, rows]) => [id, [...rows.values()]]);
      const nextText = clients.length ? JSON.stringify({ version: 1, clients }) : null;
      if (clients.length) localStorage.setItem(KEY, nextText);
      else localStorage.removeItem(KEY);
      draftText = nextText;
      saveFailed = false;
      return true;
    } catch (_) {
      saveFailed = true;
      return false;
    }
  }
  function detachDrafts(id) {
    restore();
    if (typeof id !== "string") return false;
    const previous = pending.get(id);
    const token = { entries: previous ? [...previous.values()].map(copy) : [] };
    if (!previous) return token;
    pending.delete(id);
    if (persist()) return token;
    pending.set(id, previous);
    return false;
  }
  function restoreClientDrafts(id, token) {
    restore();
    if (
      typeof id !== "string" ||
      !Array.isArray(token?.entries) ||
      token.entries.some(entry => !entry || typeof entry.id !== "string")
    )
      return false;
    const previous = pending.get(id),
      next = new Map(previous || []);
    for (const entry of token.entries) {
      if (next.has(entry.id) && signature(next.get(entry.id)) !== signature(entry)) return false;
      next.set(entry.id, copy(entry));
    }
    if (!token.entries.length) return true;
    pending.set(id, next);
    if (persist()) return true;
    if (previous) pending.set(id, previous);
    else pending.delete(id);
    return false;
  }
  function reloadDrafts() {
    pending.clear();
    selection.clear();
    loadDone = false;
    draftText = null;
    saveFailed = false;
    restore();
  }
  function entries(filtered = true) {
    const edits = bucket(api.client.id),
      mode = modeNow();
    const rows = api.client[mode]
      .filter(item => channelOf(item.draft, mode) === channel)
      .map(item => {
        const edit = edits.get(item.id);
        return {
          item,
          mode,
          draft: { ...item.draft, ...(edit?.values || {}) },
          edit,
          conflict: Boolean(edit?.originalHash && edit.originalHash !== signature(item)),
        };
      });
    for (const edit of edits.values()) {
      if (!edit.originalHash && (edit.mode || "live") === mode && channelOf(edit.base, mode) === channel)
        rows.push({
          item: { id: edit.id, worksheetSourceId: "new", draft: edit.base },
          mode,
          draft: { ...edit.base, ...edit.values },
          edit,
          conflict: false,
        });
    }
    if (!filtered) return rows;
    const target = belowOnly ? readTarget() : null;
    const visible = rows.filter(
      row =>
        row.edit ||
        ((!search || norm(row.draft.name).includes(norm(search))) &&
          (target === null || marginGoal(row.draft, row.mode, target, false)?.below)),
    );
    return orderPricingRows(visible, sortOrder);
  }
  function input(row, field, label) {
    const value = row.draft[field] ?? "";
    return `<input type="text" inputmode="${field === "name" ? "text" : "decimal"}" autocomplete="off" maxlength="${field === "name" ? 100 : 24}" data-ws-field="${field}" aria-label="${esc(label)} de ${esc(row.draft.name || "Nova linha")}" aria-describedby="ws-error-${esc(row.item.id)} ws-hint-${esc(row.item.id)}" value="${esc(value)}">`;
  }
  function stackHtml(stack) {
    const said = stack.parts.map(part => `${part.label} ${P.money(part.value)}, ${part.percent} do preço`).join("; ");
    return `<div class="ws-stack-block"><div class="ws-stack${stack.loss ? " ws-stack-over" : ""}" role="img" aria-label="Para onde vai o preço de ${P.money(stack.price)}: ${esc(said)}${stack.loss ? `; prejuízo de ${P.money(stack.loss)}` : ""}">
      ${stack.parts.map(part => `<span class="ws-c-${part.key}" style="flex-grow:${part.share}" title="${esc(part.label)}: ${P.money(part.value)} · ${part.percent} do preço"></span>`).join("")}</div>
      ${stack.loss ? `<div class="ws-stack-loss" style="margin-left:${(stack.lossStart * 100).toFixed(2)}%" title="Prejuízo: ${P.money(stack.loss)} · ${stack.lossPercent} do preço"><span>Prejuízo ${P.money(stack.loss)}</span></div>` : ""}
      <ul class="ws-stack-legend">${stack.parts.map(part => `<li><i class="ws-swatch ws-c-${part.key}" aria-hidden="true"></i><span>${esc(part.label)}</span><b>${part.percent}</b></li>`).join("")}
      ${stack.loss ? `<li class="ws-stack-legend-loss"><i class="ws-swatch ws-c-loss" aria-hidden="true"></i><span>Prejuízo</span><b>${stack.lossPercent}</b></li>` : ""}</ul></div>`;
  }
  function ratesForm(row) {
    const d = row.draft,
      live = row.mode === "live";
    const box = (field, text) => `<label>${text}${input(row, field, text)}</label>`;
    return `<fieldset class="ws-rates"><legend>Taxas deste modelo</legend><div class="ws-rates-fields">
      ${box("commission", "Comissão (%)")}${box("fixed", "Taxa fixa (R$)")}${box("tax", "Imposto (%)")}${P.usesAffiliate(d, row.mode) ? box("affiliate", "Afiliado (%)") : ""}${box("ads", "Ads por venda (R$)")}${live ? "" : box("adsPercent", "Ads (% do preço)") + box("shipping", "Frete (R$)")}</div>
      <p class="ws-rates-note" data-ws-rates-note></p></fieldset>`;
  }
  function splitDetail(row, r, split) {
    const d = row.draft,
      share = value => P.pct((value / r.price) * 100);
    const parts = Object.fromEntries(split.pieces.map(piece => [piece.key, piece.value]));
    const line = (key, text, value, note = "") =>
      value > 0
        ? `<li><span><i class="ws-swatch ws-c-${key}" aria-hidden="true"></i>${text}${note ? ` <small>${esc(note)}</small>` : ""}</span><span>− ${P.money(value)}</span></li>`
        : "";
    const platformNote = [
      r.commission > 0 ? `comissão ${P.rate(r.rates.commission)} = ${P.money(r.commission)}` : "",
      r.fixed > 0 ? `taxa fixa ${P.money(r.fixed)}` : "",
    ]
      .filter(Boolean)
      .join(" + ");
    const result = r.profit >= 0 ? `Sobra para você` : `Prejuízo`;
    const perPair = P.pairsCount(d) > 1 ? ` · ${P.money(P.perPair(r, d).profit)}/par` : "";
    const stack = priceStack(r),
      room = adsRoom(r, readTarget(), P.pairsCount(d));
    return `<p class="ws-split-title">${esc(d.name || "Nova linha")} · ${P.pairsCount(d) === 1 ? "1 par" : P.pairsCount(d) + " pares"}</p>${stack ? stackHtml(stack) : ""}<ul>
      <li class="ws-split-head"><span>Preço de venda</span><span>${P.money(r.price)}</span></li>
      ${line("coupon", "Cupom pago pela loja", parts.coupon)}${line("platform", "Plataforma", parts.platform, platformNote)}${line("tax", "Imposto", parts.tax, P.rate(r.rates.tax))}
      ${line("affiliate", "Afiliado", parts.affiliate, P.rate(r.rates.affiliate))}${line("ads", "Ads", parts.ads)}${line("shipping", "Frete do vendedor", parts.shipping)}${line("cost", "Custo do produto", parts.cost)}
      <li class="ws-split-total${r.profit < 0 ? " ws-split-loss" : ""}"><span><i class="ws-swatch ws-c-profit" aria-hidden="true"></i>${result}</span><span>${P.money(r.profit)} · ${P.pct(r.margin)}${perPair}</span></li></ul>
      <p class="ws-split-note">A plataforma fica com ${P.money(r.platform)} (${share(r.platform)} do preço).</p>${room ? adsRoomHtml(room, P.pairsCount(d)) : ""}`;
  }
  // Raio-X: um painel lateral por vez. Abrir outro fecha o anterior; fechar devolve o foco à linha.
  function closeSplit(id, back = true) {
    opened.delete(id);
    const panel = document.getElementById(`ws-split-${id}`);
    if (panel) panel.hidden = true;
    const row = document.querySelector(`[data-ws-row="${CSS.escape(id)}"]`),
      bar = row?.querySelector("[data-ws-split]");
    if (bar) {
      bar.setAttribute("aria-expanded", "false");
      if (back) {
        row.scrollIntoView({ block: "nearest" });
        bar.focus({ preventScroll: true });
      }
    }
  }
  function openSplit(id) {
    for (const other of [...opened]) if (other !== id) closeSplit(other, false);
    const panel = document.getElementById(`ws-split-${id}`);
    if (!panel) return;
    opened.add(id);
    panel.hidden = false;
    document.querySelector(`[data-ws-row="${CSS.escape(id)}"] [data-ws-split]`)?.setAttribute("aria-expanded", "true");
    panel.querySelector("[data-ws-split-close]").focus({ preventScroll: true });
  }
  function rowHtml(row, index) {
    const d = row.draft,
      id = esc(row.item.id),
      live = row.mode === "live";
    const name = esc(d.name || "Nova linha"),
      adsPercent = adsPercentNote(d, row.mode);
    const amount = key => `<td class="ws-calculated" data-ws-result="${key}">—</td>`;
    return `<tr data-ws-row="${id}">
      <th class="ws-product" scope="row"><div class="ws-product-input"><input type="checkbox" data-ws-select="${id}" aria-label="Selecionar ${name}"><span class="ws-index" aria-hidden="true">${index + 1}</span>${input(row, "name", "Produto")}</div>
        <div class="ws-row-tools"><label class="ws-pairs-label"><span class="sr">Quantidade de pares</span><select data-ws-field="pairs" aria-label="Pares de ${name}">${[1, 2, 3, 4].map(value => `<option value="${value}"${String(value) === (d.pairs ?? "1") ? " selected" : ""}>${value === 1 ? "1 par" : value + " pares"}</option>`).join("")}</select></label>
        ${live ? `<button type="button" data-ws-options aria-expanded="${expanded.has(row.item.id)}" aria-controls="ws-options-${id}" aria-label="Cupom de ${name}">Cupom</button>` : ""}<button type="button" data-ws-compare aria-label="Comparar canais de ${name}"${row.edit?.originalHash === null ? " disabled" : ""}>Comparar canais</button><button type="button" data-ws-discard aria-label="Desfazer alterações de ${name}" hidden>Desfazer</button><small class="ws-own-badge" data-ws-single hidden></small><details class="ws-own-badge" data-ws-own hidden><summary></summary><div></div></details></div>
        <small class="ws-coupon-note" data-ws-coupon-note></small><small class="ws-error" id="ws-error-${id}" data-ws-error></small><small class="ws-hint" id="ws-hint-${id}" data-ws-hint></small></th>
      <td class="ws-entry ws-keep">${input(row, "cost", "Custo total da venda em reais")}</td><td class="ws-entry ws-keep">${input(row, "price", "Preço de venda em reais")}</td><td class="ws-split ws-keep ws-col-split"><button type="button" data-ws-split aria-expanded="${opened.has(row.item.id)}" aria-controls="ws-split-${id}"><span class="ws-bar" data-ws-bar></span><span class="ws-split-text" data-ws-split-text></span></button></td><td class="ws-entry ws-reference">${input(row, "originalPrice", "Preço original em reais, apenas referência")}</td><td class="ws-entry">${input(row, "commission", "Comissão da plataforma em porcentagem")}</td>
      ${amount("commission")}<td class="ws-entry">${input(row, "fixed", "Custo fixo da plataforma em reais")}</td>${amount("platform")}
      <td class="ws-entry">${input(row, "tax", "Alíquota da empresa em porcentagem")}</td>${amount("tax")}${amount("returnBeforeAffiliate")}
      <td class="ws-entry">${input(row, "ads", "Custo de Ads por venda em reais")}<small class="ws-ads-note" data-ws-ads-note>${esc(adsPercent)}</small></td><td class="ws-entry ws-col-shipping">${input(row, "shipping", "Frete do vendedor em reais")}</td>${P.usesAffiliate(d, row.mode) ? `<td class="ws-entry">${input(row, "affiliate", "Comissão de afiliado em porcentagem")}</td>` : '<td class="ws-entry ws-na" title="Este marketplace não tem comissão de afiliado">—</td>'}${amount("affiliate")}
      <td class="ws-profit ws-goal-cell" data-ws-result="profit" data-ws-goal="profit" tabindex="0" role="button" title="Clique para escolher o lucro e ver o preço">—</td><td class="ws-margin ws-goal-cell" data-ws-result="margin" data-ws-goal="margin" tabindex="0" role="button" title="Clique para escolher a margem e ver o preço">—</td></tr>
      ${
        live
          ? `<tr class="ws-options" id="ws-options-${id}" data-ws-options-row="${id}"${expanded.has(row.item.id) ? "" : " hidden"}><td colspan="${columnSpan()}"><div class="ws-options-fields">
        <label>Tipo de cupom<select data-ws-field="couponType"><option value="percent"${d.couponType !== "fixed" ? " selected" : ""}>Porcentagem (%)</option><option value="fixed"${d.couponType === "fixed" ? " selected" : ""}>Valor em reais (R$)</option></select></label>
        <label>Cupom${input(row, "coupon", "Cupom")}</label><label>Quem paga o cupom<select data-ws-field="couponFunded"><option value="false"${!d.couponFunded ? " selected" : ""}>Loja</option><option value="true"${d.couponFunded ? " selected" : ""}>Plataforma</option></select></label>
        <p>O cupom é aplicado ao preço de venda. O valor pago pelo cliente aparece junto ao produto.</p></div></td></tr>`
          : ""
      }
      <tr class="ws-goal-row" data-ws-goal-row="${id}"${goals.has(row.item.id) ? "" : " hidden"}><td colspan="${columnSpan()}"><div class="ws-goal" data-ws-goal-panel role="group" aria-label="Preço pelo lucro desejado">${goals.has(row.item.id) ? goalPanel(row) : ""}</div></td></tr>
      <tr class="ws-split-row" id="ws-split-${id}" data-ws-split-row="${id}"${opened.has(row.item.id) ? "" : " hidden"}><td colspan="${columnSpan()}"><div class="ws-split-wrap" role="dialog" aria-label="Raio-X do preço de ${name}"><div class="ws-drawer-head"><strong>Raio-X do preço</strong><button type="button" class="ws-split-close" data-ws-split-close aria-label="Fechar o raio-X de ${name}">Fechar ✕</button></div><div class="ws-split-detail" data-ws-split-detail></div>${ratesForm(row)}</div></td></tr>`;
  }
  function goalPanel(row) {
    const state = goals.get(row.item.id) || { kind: "profit", text: "" };
    return `<div class="ws-goal-fields"><label>Quero<select data-ws-goal-kind><option value="profit"${state.kind === "profit" ? " selected" : ""}>lucro em reais (R$)</option><option value="margin"${state.kind === "margin" ? " selected" : ""}>margem (%)</option></select></label>
      <label>Valor<input data-ws-goal-value inputmode="decimal" autocomplete="off" value="${esc(state.text)}" aria-describedby="ws-goal-result-${esc(row.item.id)}"></label></div>
      <p class="ws-goal-result" id="ws-goal-result-${esc(row.item.id)}" data-ws-goal-result aria-live="polite"></p>
      <div class="ws-goal-actions"><button type="button" class="ws-goal-primary" data-ws-goal-apply>Aplicar nesta linha</button><button type="button" data-ws-goal-copy>Criar cópia com esse preço</button><button type="button" class="ws-link" data-ws-goal-cancel>Cancelar</button></div>`;
  }
  function goalNow(row) {
    const state = goals.get(row.item.id);
    if (!state) return null;
    const goal = readGoal(state.text, state.kind);
    return { state, goal, found: goal ? priceForGoal(row.draft, row.mode, goal) : null };
  }
  function paintGoal(row) {
    const panel = document.querySelector(`[data-ws-goal-row="${CSS.escape(row.item.id)}"]`);
    if (!panel || panel.hidden) return;
    const now = goalNow(row),
      out = panel.querySelector("[data-ws-goal-result]");
    const current = P.calculate(row.draft, row.mode);
    let text = "",
      usable = false;
    if (!now.goal)
      text =
        now.state.kind === "margin" ? "Digite uma margem de 0 a 99, como 15." : "Digite o lucro em reais, como 10,00.";
    else if (!now.found) text = "Complete custo, preço e taxas da linha para calcular.";
    else if (now.found.impossible) text = `Com essas taxas nenhum preço dá ${goalLabel(now.goal)}.`;
    else {
      const r = now.found.result,
        diff = now.found.price - current.price;
      const pairs = P.pairsCount(row.draft) > 1 ? ` · ${P.money(P.perPair(r, row.draft).profit)}/par` : "";
      text =
        diff === 0
          ? `O preço atual (${P.money(current.price)}) já dá ${goalLabel(now.goal)}.`
          : `Vender por <strong>${P.money(now.found.price)}</strong> (hoje ${P.money(current.price)}, ${diff > 0 ? "+" : "−"}${P.money(Math.abs(diff))}) · lucro ${P.money(r.profit)}${pairs} · margem ${P.pct(r.margin)}`;
      usable = diff !== 0;
    }
    out.innerHTML = text;
    for (const button of panel.querySelectorAll("[data-ws-goal-apply], [data-ws-goal-copy]"))
      button.disabled = !usable || api.readOnly();
  }
  function openGoal(id, kind) {
    const row = findRow(id);
    if (!row) return;
    const r = P.calculate(row.draft, row.mode);
    goals.set(id, {
      kind,
      text: r.valid ? P.formatBR(kind === "profit" ? r.profit / 100 : Math.round(r.margin * 10) / 10) : "",
    });
    const panel = document.querySelector(`[data-ws-goal-row="${CSS.escape(id)}"]`);
    panel.querySelector("[data-ws-goal-panel]").innerHTML = goalPanel(row);
    panel.hidden = false;
    paintGoal(row);
    const input = panel.querySelector("[data-ws-goal-value]");
    input.focus();
    input.select();
  }
  function closeGoal(id) {
    goals.delete(id);
    const panel = document.querySelector(`[data-ws-goal-row="${CSS.escape(id)}"]`);
    if (panel) panel.hidden = true;
    document.querySelector(`[data-ws-row="${CSS.escape(id)}"] [data-ws-goal="profit"]`)?.focus();
  }
  function useGoal(id, copy) {
    const row = findRow(id),
      now = row && goalNow(row);
    if (!now?.found || now.found.impossible || api.readOnly()) return;
    const price = P.formatBR(now.found.price / 100);
    if (copy) {
      const suffix = ` (${goalLabel(now.goal)})`,
        name = (row.draft.name || "Produto").slice(0, 100 - suffix.length) + suffix;
      const newId = P.uid();
      bucket(api.client.id).set(newId, {
        id: newId,
        mode: row.mode,
        originalHash: null,
        base: { ...P.clone(row.draft), name, price },
        values: {},
      });
      goals.delete(id);
      persist();
      renderRows();
      document.querySelector(`[data-ws-row="${CSS.escape(newId)}"]`)?.scrollIntoView({ block: "center" });
      document.querySelector(`[data-ws-row="${CSS.escape(newId)}"] [data-ws-field="name"]`)?.focus();
      api.notify(
        `Cópia criada por ${P.money(now.found.price)}. A linha original não mudou. Clique em Salvar alterações para guardar.`,
      );
      return;
    }
    setField(row, "price", price);
    goals.delete(id);
    persist();
    renderRows();
    document.querySelector(`[data-ws-row="${CSS.escape(id)}"] [data-ws-goal="profit"]`)?.focus();
    api.notify(
      `Preço alterado para ${P.money(now.found.price)}. Clique em Salvar alterações para guardar, ou Desfazer.`,
    );
  }
  function readTarget() {
    const text = $("ws-target").value.trim(),
      number = text ? P.parseBR(text) : null;
    const ok = !text || (number !== null && number >= 0 && number < 100);
    $("ws-target").setAttribute("aria-invalid", String(!ok));
    return ok ? number : null;
  }
  function findRow(id) {
    return entries(false).find(row => row.item.id === id);
  }
  function paint(row) {
    const tr = document.querySelector(`[data-ws-row="${CSS.escape(row.item.id)}"]`);
    if (!tr) return;
    const check = validate(row.draft, row.mode),
      r = check.result;
    const valid = r.valid && !check.errors.name && !check.errors.pairs && !row.conflict;
    tr.classList.toggle("ws-edited", Boolean(row.edit));
    tr.classList.toggle("ws-invalid", !valid);
    for (const cell of tr.querySelectorAll("[data-ws-result]")) {
      const key = cell.dataset.wsResult;
      const value = key === "returnBeforeAffiliate" ? r.returnValue + r.affiliate : r[key];
      cell.textContent = valid ? (key === "margin" ? P.pct(value) : P.money(value)) : "—";
      cell.classList.toggle("ws-negative", valid && value < 0);
      if (key === "profit" && valid && P.pairsCount(row.draft) > 1) {
        const small = document.createElement("small");
        small.textContent = P.money(P.perPair(r, row.draft).profit) + "/par";
        cell.append(small);
      }
    }
    const adsNote = tr.querySelector("[data-ws-ads-note]");
    if (adsNote) adsNote.textContent = valid ? adsEffective(r) : adsPercentNote(row.draft, row.mode);
    const target = readTarget(),
      goal = valid ? marginGoal(row.draft, row.mode, target) : null;
    tr.classList.toggle("ws-below", Boolean(goal?.below));
    if (goal?.below) {
      const small = document.createElement("small");
      small.textContent =
        goal.price === null ? `Abaixo de ${P.pct(target)}` : `${P.money(goal.price)} dá ${P.pct(target)}`;
      tr.querySelector('[data-ws-result="margin"]').append(small);
    }
    const error = tr.querySelector("[data-ws-error]");
    error.textContent = row.conflict
      ? "Esta linha mudou em outra tela. Desfaça a edição para carregar os valores atuais."
      : Object.values(check.errors)[0] || "";
    const hints = rowHints(valid ? r : { valid: false });
    tr.querySelector("[data-ws-hint]").textContent = hints.text;
    for (const control of tr.querySelectorAll("[data-ws-field]")) {
      control.setAttribute("aria-invalid", String(Boolean(check.errors[control.dataset.wsField])));
      control.classList.toggle("ws-blank", hints.blank.includes(control.dataset.wsField));
    }
    const split = valid ? priceSplit(r) : null,
      bar = tr.querySelector("[data-ws-bar]");
    bar.innerHTML = split
      ? split.pieces
          .map(
            piece =>
              `<span class="ws-c-${piece.key}" style="flex-grow:${piece.share}" title="${piece.label}: ${P.money(piece.value)}"></span>`,
          )
          .join("")
      : "";
    tr.querySelector("[data-ws-split-text]").textContent = !split
      ? "Complete a linha"
      : split.loss
        ? `Prejuízo de ${P.money(split.loss)}`
        : `Plataforma ${P.money(r.platform)} · Imposto ${P.money(r.tax)}`;
    tr.querySelector("[data-ws-split]").setAttribute(
      "aria-label",
      split
        ? `Extrato de ${row.draft.name || "nova linha"}: ${split.pieces.map(piece => `${piece.label} ${P.money(piece.value)}`).join(", ")}${split.loss ? `, prejuízo ${P.money(split.loss)}` : ""}`
        : `Extrato de ${row.draft.name || "nova linha"}: linha incompleta`,
    );
    tr.classList.toggle("ws-loss", Boolean(split?.loss));
    const detail = document.querySelector(`[data-ws-split-row="${CSS.escape(row.item.id)}"] [data-ws-split-detail]`);
    if (detail)
      detail.innerHTML = split
        ? splitDetail(row, r, split)
        : '<p class="ws-split-note">Complete custo, preço e taxas para ver o extrato.</p>';
    const own = ownRates(row.draft, currentPreset(), row.mode);
    tr.classList.toggle("ws-own-rates", own.length > 0);
    const badge = tr.querySelector("[data-ws-own]"),
      notice = rateNotice(own);
    const single = tr.querySelector("[data-ws-single]");
    single.hidden = own.length !== 1;
    single.textContent = notice.summary;
    badge.hidden = own.length < 2;
    if (own.length < 2) badge.open = false;
    badge.querySelector("summary").textContent = notice.summary;
    badge.querySelector("div").textContent = notice.details.join("\n");
    badge.title = notice.details.join(" · ");
    const ratesNote = document.querySelector(`[data-ws-split-row="${CSS.escape(row.item.id)}"] [data-ws-rates-note]`);
    if (ratesNote)
      ratesNote.textContent = own.length
        ? notice.details.join(" · ")
        : "Usa os Padrões do marketplace. Mude aqui para valer só neste modelo.";
    for (const control of document.querySelectorAll(`[data-ws-split-row="${CSS.escape(row.item.id)}"] [data-ws-field]`))
      control.setAttribute("aria-invalid", String(Boolean(check.errors[control.dataset.wsField])));
    const note = tr.querySelector("[data-ws-coupon-note]");
    const offer = r.customerOffer || (r.valid ? r : null);
    note.textContent =
      offer && offer.coupon > 0
        ? `Cliente paga ${P.money(offer.customerPrice)} · cupom pela ${row.draft.couponFunded ? "plataforma" : "loja"}`
        : "";
    tr.querySelector("[data-ws-discard]").hidden = !row.edit;
    for (const cell of tr.querySelectorAll("[data-ws-goal]"))
      cell.setAttribute(
        "aria-label",
        `${cell.dataset.wsGoal === "profit" ? "Lucro" : "Margem"} ${cell.textContent}. Enter para escolher ${cell.dataset.wsGoal === "profit" ? "o lucro" : "a margem"} e ver o preço.`,
      );
    paintGoal(row);
  }
  function pendingSummary() {
    restore();
    const clients = [];
    let count = 0;
    for (const [id, rows] of pending) {
      if (!rows.size) continue;
      const client = api?.clients.find(c => c.id === id);
      clients.push({ id, name: client?.name || "Cliente indisponível", count: rows.size });
      count += rows.size;
    }
    if (defaultsDirty && api) {
      const current = clients.find(item => item.id === api.client.id);
      if (current) current.count++;
      else clients.push({ id: api.client.id, name: api.client.name, count: 1 });
      count++;
    }
    return { count, clients, canKeep: !defaultsDirty && !saveFailed && draftsCurrent() };
  }
  function draftsCurrent() {
    try {
      return localStorage.getItem(KEY) === draftText;
    } catch (_) {
      return false;
    }
  }
  // A barra só existe enquanto há o que salvar. "✓ Salvo" fica um instante no botão e ela sai.
  let justSaved = false,
    savedTimer = 0;
  function confirmSaved() {
    justSaved = true;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => {
      justSaved = false;
      paintStatus();
    }, 2200);
  }
  function paintGlobal() {
    const { count, clients } = pendingSummary(),
      here = bucket(api.client.id).size;
    $("ws-pending").hidden = !count && !justSaved;
    const button = $("ws-save-all");
    button.hidden = count === here;
    button.disabled = api.readOnly();
    button.textContent = `Salvar tudo (${count})`;
    button.title = "Salva as alterações de todos os clientes e os Padrões digitados";
    // Um botão principal por vez: com linhas daqui para salvar, "Salvar tudo" fica em segundo.
    button.classList.toggle("primario", !here);
    button.classList.toggle("secundario", Boolean(here));
    $("ws-review").hidden = !count;
    if (!count) $("ws-review").open = false;
    $("ws-review-title").textContent = `Alterações pendentes (${count})`;
    $("ws-review-list").textContent = clients.map(c => `${c.name} · ${c.count}`).join("\n");
  }
  function paintStatus() {
    paintGlobal();
    $("ws-below-only").disabled = readTarget() === null;
    $("ws-below-only").checked = belowOnly && !$("ws-below-only").disabled;
    const count = bucket(api.client.id).size;
    $("ws-save").hidden = !count && !justSaved;
    $("ws-save").disabled = !count || api.readOnly();
    $("ws-save").classList.toggle("ws-saved", !count && justSaved);
    $("ws-discard-all").hidden = !count;
    $("ws-copy-client").disabled = Boolean(count) || api.readOnly();
    $("ws-copy-client").title = count
      ? "Salve ou desfaça as alterações antes de copiar o cliente."
      : "Criar outro cliente com as precificações e taxas deste cliente";
    $("ws-save").textContent = count ? `Salvar alterações (${count})` : "✓ Salvo";
    const hiddenEdits = [...bucket(api.client.id).keys()].filter(
      id => !entries().some(row => row.item.id === id),
    ).length;
    $("ws-save-status").textContent = api.readOnly()
      ? "Gravação pausada. Reabra o aplicativo para continuar."
      : saveFailed
        ? "As alterações estão só nesta janela. Não foi possível guardar o rascunho. Salve antes de fechar."
        : count
          ? `${count} ${count === 1 ? "linha alterada" : "linhas alteradas"}${hiddenEdits ? ` · ${hiddenEdits} fora da visualização` : ""}. Clique em Salvar alterações.`
          : defaultsDirty
            ? "Há Padrões ainda não guardados."
            : pendingAny()
              ? "Há alterações pendentes em outro cliente."
              : "Alterações salvas neste computador.";
    $("ws-save-status").classList.toggle("ws-warning", saveFailed || pendingAny() || defaultsDirty);
    paintPending();
    const rows = entries(),
      target = readTarget(),
      below = rows.filter(row => marginGoal(row.draft, row.mode, target, false)?.below).length;
    $("ws-row-count").textContent =
      `${rows.length} ${rows.length === 1 ? "produto" : "produtos"} · ${current().title}${target === null ? "" : ` · ${below || "nenhum"} abaixo de ${P.pct(target)}`}`;
    paintSelection();
    api.refreshContext();
  }
  // Mostra em que cliente e em que aba estão as linhas não salvas.
  function paintPending() {
    const mark = (button, count) => {
      const label = button.querySelector(".ws-tab-pending");
      label.textContent = count ? ` · ${count} não ${count === 1 ? "salva" : "salvas"}` : "";
    };
    for (const button of $("ws-client-tabs").querySelectorAll("[data-ws-client]"))
      mark(button, pending.get(button.dataset.wsClient)?.size || 0);
    const edits = [...bucket(api.client.id).values()].map(edit => {
      const mode = edit.mode || "live";
      return channelOf(api.client[mode]?.find(row => row.id === edit.id)?.draft || edit.base, mode);
    });
    for (const button of $("ws-channel-tabs").querySelectorAll("[data-ws-channel]"))
      mark(button, edits.filter(id => id === button.dataset.wsChannel).length);
  }
  function paintSelection() {
    const rows = entries(),
      visible = new Set(rows.map(row => row.item.id));
    for (const id of selection) if (!visible.has(id)) selection.delete(id);
    const count = selection.size;
    $("ws-selection").hidden = !count;
    $("ws-selection-count").textContent = `${count} ${count === 1 ? "selecionado" : "selecionados"} de ${rows.length}`;
    $("ws-select-all").checked = rows.length > 0 && count === rows.length;
    $("ws-select-all").indeterminate = count > 0 && count < rows.length;
    $("ws-select-all").disabled = !rows.length;
    $("ws-delete-selected").disabled = api.readOnly();
    $("ws-copy-channel").disabled = api.readOnly() || enabledChannels(api.client).length < 2;
    $("ws-copy-channel").title =
      enabledChannels(api.client).length < 2 ? "Adicione outro marketplace para copiar." : "";
    $("ws-delete-selected").textContent = `Excluir ${count === 1 ? "selecionado" : "selecionados"} (${count})`;
    $("ws-report-selected").textContent = `PDF dos selecionados (${count})`;
    $("ws-pdf").textContent = count ? `Gerar PDF (${count})` : "Gerar PDF";
    $("ws-affiliate-pdf").textContent = count ? `Gerar PDF para afiliado (${count})` : "Gerar PDF para afiliado";
    for (const control of $("ws-body").querySelectorAll("[data-ws-select]")) {
      control.checked = selection.has(control.dataset.wsSelect);
      control.closest("[data-ws-row]").classList.toggle("ws-selected", control.checked);
    }
  }
  // A tabela é refeita inteira. Quem estava nela volta ao mesmo campo, com o cursor no lugar; se a
  // linha saiu, vai para a que ficou na posição dela.
  function renderRows() {
    const active = document.activeElement,
      body = $("ws-body");
    const row = active?.closest?.("[data-ws-row], [data-ws-options-row]");
    if (!row || !body.contains(row)) {
      drawRows();
      return;
    }
    const id = row.dataset.wsRow || row.dataset.wsOptionsRow;
    const position = [...body.querySelectorAll("[data-ws-row]")].findIndex(item => item.dataset.wsRow === id);
    const control = active.dataset.wsField
      ? `[data-ws-field="${active.dataset.wsField}"]`
      : "wsSelect" in active.dataset
        ? "[data-ws-select]"
        : "wsOptions" in active.dataset
          ? "[data-ws-options]"
          : '[data-ws-field="name"]';
    const cursor = active.matches('input[type="text"]') ? [active.selectionStart, active.selectionEnd] : null;
    drawRows();
    const rows = [...body.querySelectorAll("[data-ws-row]")];
    const same = body.querySelector(
      `:is([data-ws-row="${CSS.escape(id)}"], [data-ws-options-row="${CSS.escape(id)}"]) ${control}`,
    );
    const target =
      same || rows[Math.min(position, rows.length - 1)]?.querySelector('[data-ws-field="name"]') || $("ws-new-row");
    target.focus({ preventScroll: Boolean(same) });
    if (same && cursor) same.setSelectionRange(...cursor);
  }
  function drawRows() {
    const rows = entries();
    $("ws-body").innerHTML = rows.map(rowHtml).join("");
    $("ws-empty").hidden = Boolean(rows.length);
    $("ws-empty").textContent =
      belowOnly && readTarget() !== null
        ? "Nenhum produto abaixo da margem mínima no filtro atual."
        : search
          ? `Nenhum produto encontrado em ${current().label}. Limpe a busca ou use Nova linha para incluir um produto.`
          : `Nenhum produto em ${current().label}. Use Nova linha para incluir uma precificação.`;
    rows.forEach(paint);
    $("ws-body")
      .querySelectorAll('input:not([type="checkbox"]),select')
      .forEach(control => {
        control.disabled = api.readOnly();
      });
    measureScroll();
    paintStatus();
  }
  let barWidth = null,
    fitted = null,
    alignTimer = 0,
    stuck = { left: false, right: false };
  // Largura da barra de rolagem vertical neste zoom, medida fora da tela.
  function scrollbarWidth() {
    if (barWidth === null) {
      const probe = document.createElement("div"),
        style = getComputedStyle(document.querySelector(".ws-scroll"));
      probe.style.cssText = "position:absolute;top:-999px;width:60px;height:60px;overflow:scroll";
      probe.style.scrollbarColor = style.scrollbarColor;
      probe.style.scrollbarWidth = style.scrollbarWidth;
      document.body.append(probe);
      barWidth = probe.offsetWidth - probe.clientWidth;
      probe.remove();
    }
    return barWidth;
  }
  // Sombra na borda das colunas fixas enquanto houver colunas escondidas daquele lado.
  function paintScrollEdges() {
    const scroll = document.querySelector(".ws-scroll"),
      end = scroll.scrollWidth - scroll.clientWidth;
    scroll.classList.toggle("ws-more-left", stuck.left && scroll.scrollLeft > 1);
    scroll.classList.toggle("ws-more-right", stuck.right && scroll.scrollLeft < end - 1);
  }
  // O encaixe do CSS só age com alguma linha de produto à vista. Com só um extrato na tela, a rolagem
  // lateral pararia entre duas colunas; ao fim de cada rolagem, o que ficou fora do encaixe é alinhado.
  function alignColumns() {
    if (!fitted) return;
    const scroll = document.querySelector(".ws-scroll");
    const target = alignedScroll(scroll.scrollLeft, fitted.column, scroll.scrollWidth - scroll.clientWidth);
    if (Math.abs(target - scroll.scrollLeft) > 1) scroll.scrollLeft = target;
  }
  /**
   * Mede a planilha depois de desenhar ou de mudar de tamanho: a largura à vista, usada pelo extrato, e,
   * em Todas as colunas, as larguras que deixam só colunas inteiras entre Produto e Lucro (fitColumns).
   */
  function measureScroll() {
    const scroll = document.querySelector(".ws-scroll"),
      width = scroll.clientWidth;
    scroll.style.setProperty("--ws-width", width + "px");
    if (!(width > 0) || typeof getComputedStyle !== "function") return;
    const table = scroll.querySelector(".ws-table"),
      headers = [...table.querySelectorAll("thead th")];
    // O worksheet.css zera --ws-fit-product nas telas em que Lucro e Margem já não ficam fixos.
    const product = parseFloat(getComputedStyle(scroll).getPropertyValue("--ws-fit-product"));
    const bar = scroll.offsetWidth - width - 2 * scroll.clientLeft;
    const fit =
      table.classList.contains("ws-resumo") || !(product > 0)
        ? null
        : fitColumns({
            width,
            reserve: bar > 1 ? 0 : scrollbarWidth(),
            product,
            count: headers.filter(th => th.getClientRects().length).length - 3,
          });
    scroll.classList.toggle("ws-fit", Boolean(fit && !fit.loose));
    scroll.classList.toggle("ws-loose", Boolean(fit?.loose));
    fitted = fit && !fit.loose ? fit : null;
    if (fitted) {
      scroll.style.setProperty("--ws-product", fit.product + "px");
      scroll.style.setProperty("--ws-column", fit.column + "px");
      alignColumns();
    }
    const side = (th, edge) => Boolean(th) && getComputedStyle(th)[edge] !== "auto";
    stuck = { left: side(headers[0], "left"), right: side(table.querySelector("thead th.ws-th-profit"), "right") };
    paintScrollEdges();
  }
  // Resumo mostra produto, custo, preço, para onde vai o preço, lucro e margem; Todas as colunas é a planilha inteira.
  // As linhas de cupom e de extrato ocupam só as colunas à vista; contar as escondidas encolhe a tabela.
  function columnSpan() {
    return document.querySelector(".ws-table").classList.contains("ws-resumo") ? 6 : 18;
  }
  function paintColumns() {
    const summary = api.viewChoice("colunas") !== "todas";
    document.querySelector(".ws-table").classList.toggle("ws-resumo", summary);
    for (const cell of document.querySelectorAll(".ws-options > td, .ws-split-row > td, .ws-goal-row > td"))
      cell.colSpan = columnSpan();
    for (const button of document.querySelectorAll("[data-ws-columns]"))
      button.setAttribute("aria-pressed", String((button.dataset.wsColumns === "resumo") === summary));
    $("ws-scroll-columns").hidden = summary;
    $("ws-back-summary").hidden = summary;
    measureScroll();
    document.querySelector(".ws-scroll").scrollLeft = 0;
  }
  function show(context) {
    if (!api) {
      $("ws-target").value = context.viewChoice("margem") ?? "";
      const savedSort = context.viewChoice("ordenar");
      if (["original", "profit-desc", "profit-asc", "margin-desc", "margin-asc"].includes(savedSort))
        sortOrder = savedSort;
      $("ws-sort").value = sortOrder;
    }
    api = context;
    if (selectionOwner !== context.client.id) {
      selection.clear();
      selectionOwner = context.client.id;
      search = "";
      $("ws-search").value = "";
      defaultsDirty = false;
      defaultsKey = "";
    }
    if (!enabledChannels(context.client).some(item => item.id === channel)) {
      channel = enabledChannels(context.client)[0].id;
      selection.clear();
      search = "";
      $("ws-search").value = "";
      defaultsDirty = false;
    }
    restore();
    $("ws-client-tabs").innerHTML = context.clients
      .map(
        owner =>
          `<button type="button" data-ws-client="${esc(owner.id)}" aria-pressed="${owner.id === context.client.id}" title="${esc(owner.name)}"><span class="ws-tab-name">${esc(owner.name)}</span><span class="ws-tab-pending"></span></button>`,
      )
      .join("");
    $("ws-client-name").textContent = context.client.name;
    paintChannel();
    paintUnplaced();
    paintColumns();
    renderRows();
  }
  function paintUnplaced() {
    const items = unplaced(api.client),
      one = items.length === 1;
    $("ws-unplaced").hidden = !items.length;
    $("ws-unplaced-title").textContent =
      `${items.length} ${one ? "precificação sem marketplace não aparece" : "precificações sem marketplace não aparecem"} nas abas. Escolher ${one ? "o marketplace dela" : "o marketplace de cada uma"}`;
    $("ws-unplaced-save").disabled = api.readOnly();
    $("ws-unplaced-list").innerHTML = items
      .map(
        item => `<label>
      <span>${esc(item.draft.name)} <small>${esc(item.draft.channel || "sem canal")}</small></span>
      <select data-ws-place="${esc(item.id)}"><option value="">Deixar como está</option>${CHANNELS.filter(
        option => option.mode === "marketplace",
      )
        .map(option => `<option value="${option.id}">${esc(option.label)}</option>`)
        .join("")}</select></label>`,
      )
      .join("");
  }
  function placeRows() {
    const chosen = [...$("ws-unplaced-list").querySelectorAll("[data-ws-place]")].filter(control => control.value);
    if (!chosen.length) {
      api.notify("Escolha o marketplace de pelo menos uma precificação.", "error");
      return;
    }
    const edits = chosen.map(control => {
      const item = api.client.marketplace.find(saved => saved.id === control.dataset.wsPlace),
        target = CHANNELS.find(option => option.id === control.value);
      return {
        id: item.id,
        mode: "marketplace",
        originalHash: signature(item),
        values: { channel: target.channel, preset: target.id },
      };
    });
    if (!api.saveRows(edits)) return;
    const enabled = enabledChannels(api.client).map(item => item.id),
      targets = [...new Set(chosen.map(control => control.value))];
    if (targets.some(id => !enabled.includes(id))) api.setChannels([...new Set([...enabled, ...targets])]);
    paintUnplaced();
    switchChannel(targets[0], true);
    api.notify(
      edits.length === 1
        ? "A precificação agora aparece na planilha."
        : `${edits.length} precificações agora aparecem na planilha.`,
    );
  }
  function currentPreset() {
    return (
      api.presetsOf(modeNow()).find(item => item.id === channel) || {
        ...P.presets[modeNow()].find(item => item.id === channel),
        ...current(),
      }
    );
  }
  function paintChannel() {
    const mode = modeNow(),
      preset = currentPreset();
    $("ws-channel-tabs").innerHTML = enabledChannels(api.client)
      .map(
        item =>
          `<button type="button" data-ws-channel="${item.id}" aria-pressed="${item.id === channel}" title="${esc(item.label)}"><span class="ws-tab-name">${esc(item.label)}</span><span class="ws-tab-pending"></span></button>`,
      )
      .join("");
    if ($("ws-manage-channels")) $("ws-manage-channels").disabled = api.readOnly();
    document.querySelector(".ws-table").dataset.mode = mode;
    document.querySelector(".ws-table caption").textContent =
      `Precificação de ${current().title}. Células de entrada editáveis e resultados calculados por produto.`;
    const affiliate = P.usesAffiliate({ channel: preset.channel }, mode);
    $("ws-def-affiliate").closest("label").hidden = !affiliate;
    $("ws-affiliate-pdf").hidden = !affiliate;
    $("ws-defaults-title").textContent = `Padrões de ${current().label} para ${api.client.name}`;
    $("ws-new-row").textContent = `+ Nova linha em ${current().label}`;
    const key = api.client.id + ":" + channel;
    if (key !== defaultsKey) $("ws-defaults-status").textContent = "";
    if (key !== defaultsKey || !defaultsDirty) {
      defaultsKey = key;
      defaultsDirty = false;
      for (const field of DEFAULT_FIELDS) {
        $("ws-def-" + field).value = preset[field] ?? "";
        $("ws-def-" + field).setAttribute("aria-invalid", "false");
      }
      const ads = adsDefault(preset, mode),
        percentOption = $("ws-def-ads-percent");
      if (percentOption) {
        percentOption.disabled = mode !== "marketplace";
        percentOption.textContent = mode === "marketplace" ? "% do preço" : "% do preço (só marketplaces)";
      }
      $("ws-def-ads-unit").value = ads && ads.adsPercent && mode === "marketplace" ? "percent" : "money";
      $("ws-def-ads").value = !ads ? "" : $("ws-def-ads-unit").value === "percent" ? ads.adsPercent : ads.ads;
      $("ws-def-ads").setAttribute("aria-invalid", "false");
      const used = affiliate ? DEFAULT_FIELDS : DEFAULT_FIELDS.filter(field => field !== "affiliate");
      const adsText = !ads
        ? ""
        : ads.adsPercent
          ? `, Ads ${P.rate(P.parseBR(ads.adsPercent))} do preço`
          : `, Ads ${P.money(Number(P.toCents(P.parseBR(ads.ads) ?? 0)))} por venda`;
      $("ws-defaults-summary").textContent = capital(defaultsSummary(preset, used)) + adsText + ".";
      $("ws-defaults-note").textContent = defaultsOrigin(preset, used);
      $("ws-defaults").open =
        api.viewChoice("padroes") === "aberto" || used.some(field => !String(preset[field] ?? "").trim());
    }
  }
  function canSwitch() {
    if (!defaultsDirty) return true;
    api.notify("Guarde os Padrões editados antes de trocar de cliente ou marketplace.", "error");
    $("ws-defaults").open = true;
    $("ws-defaults-save").focus();
    return false;
  }
  function switchChannel(id, focus = false) {
    if (!enabledChannels(api.client).some(item => item.id === id)) return;
    if (!canSwitch()) return;
    channel = id;
    selection.clear();
    search = "";
    $("ws-search").value = "";
    defaultsDirty = false;
    paintChannel();
    renderRows();
    if (focus) document.querySelector(`[data-ws-channel="${CSS.escape(channel)}"]`)?.focus({ preventScroll: true });
  }
  function openChannels() {
    if (api.readOnly()) return;
    channelsOwner = api.client.id;
    channelsReturnToTab = false;
    const enabled = new Set(enabledChannels(api.client).map(item => item.id));
    const edits = [...bucket(api.client.id).values()];
    $("channels-title").textContent = `Marketplaces de ${api.client.name}`;
    $("channels-error").textContent = "";
    $("channels-list").innerHTML =
      `<p class="channels-note">Retirar uma aba guarda suas precificações, taxas e rascunhos. Ao adicionar novamente, esses dados voltam a aparecer. Alterações de abas retiradas também entram em Salvar alterações.</p>${CHANNELS.map(
        item => {
          const count = api.client[item.mode].filter(row => channelOf(row.draft, item.mode) === item.id).length;
          const drafts = edits.filter(edit => {
            const mode = edit.mode || "live";
            const original = api.client[mode]?.find(row => row.id === edit.id);
            return channelOf(original?.draft || edit.base, mode) === item.id;
          }).length;
          return `<label class="channels-option"><input type="checkbox" data-ws-channel-option="${item.id}"${enabled.has(item.id) ? " checked" : ""}><span><strong>${esc(item.label)}</strong><small>${count} ${count === 1 ? "precificação salva" : "precificações salvas"}${drafts ? ` · ${drafts} ${drafts === 1 ? "rascunho" : "rascunhos"}` : ""}</small></span></label>`;
        },
      ).join("")}`;
    $("channels-dialog").showModal();
  }
  function saveChannels() {
    if (!canSwitch()) return;
    if (api.readOnly() || channelsOwner !== api.client.id) {
      $("channels-dialog").close();
      return;
    }
    const ids = [...$("channels-list").querySelectorAll("[data-ws-channel-option]:checked")].map(
      input => input.dataset.wsChannelOption,
    );
    if (!ids.length) {
      $("channels-error").textContent = "Mantenha pelo menos um marketplace para este cliente.";
      $("channels-list").querySelector("input")?.focus();
      return;
    }
    if (!api.setChannels(ids)) {
      $("channels-error").textContent =
        "Não foi possível guardar os marketplaces. Sua escolha continua aqui; tente novamente.";
      return;
    }
    if (!ids.includes(channel)) channel = ids[0];
    selection.clear();
    search = "";
    $("ws-search").value = "";
    defaultsDirty = false;
    channelsReturnToTab = true;
    $("channels-dialog").close();
    paintChannel();
    renderRows();
    document.querySelector(`[data-ws-channel="${CSS.escape(channel)}"]`)?.focus({ preventScroll: true });
    api.notify("Marketplaces atualizados. Precificações, taxas e rascunhos foram preservados.", "success");
  }
  // Lê os campos de Padrões; em branco vale o padrão geral.
  function readDefaults() {
    const mode = modeNow(),
      preset = currentPreset(),
      values = {};
    const names = { tax: "Alíquota", commission: "Comissão", fixed: "Taxa fixa", affiliate: "Afiliado" };
    const useAffiliate = P.usesAffiliate({ channel: preset.channel }, mode);
    let bad = null;
    for (const field of DEFAULT_FIELDS) {
      if (field === "affiliate" && !useAffiliate) continue;
      const input = $("ws-def-" + field),
        text = input.value.trim(),
        number = text ? P.parseBR(text) : 0;
      const ok =
        number !== null &&
        number >= 0 &&
        text.length <= 20 &&
        (field === "fixed" ? Number.isSafeInteger(Math.round(number * 100)) : number <= 100);
      input.setAttribute("aria-invalid", String(!ok));
      if (!ok) {
        bad ??= input;
        api.notify(
          `${names[field]}: ${field === "fixed" ? "informe um valor válido em reais" : "use um percentual de 0 a 100"}.`,
          "error",
        );
      } else if (text) values[field] = text;
    }
    const adsInput = $("ws-def-ads"),
      adsText = adsInput.value.trim(),
      percent = $("ws-def-ads-unit").value === "percent" && mode === "marketplace";
    const adsNumber = adsText ? P.parseBR(adsText) : 0;
    const adsOk =
      adsNumber !== null &&
      adsNumber >= 0 &&
      adsText.length <= 20 &&
      (percent ? adsNumber <= 100 : Number.isSafeInteger(Math.round(adsNumber * 100)));
    adsInput.setAttribute("aria-invalid", String(!adsOk));
    if (!adsOk) {
      bad ??= adsInput;
      api.notify(`Ads: ${percent ? "use um percentual de 0 a 100" : "informe um valor válido em reais"}.`, "error");
    } else if (adsText) values[percent ? "adsPercent" : "ads"] = adsText;
    if (bad) {
      bad.focus();
      return null;
    }
    return values;
  }
  function saveDefaults() {
    if (api.readOnly()) return;
    const values = readDefaults();
    if (!values) return;
    if (!api.saveDefaults(modeNow(), channel, values)) return;
    defaultsDirty = false;
    defaultsKey = "";
    paintChannel();
    paintStatus();
    $("ws-defaults-status").textContent = "Padrão guardado. Novas linhas deste marketplace começam com esses valores.";
  }
  function applyDefaults() {
    if (api.readOnly()) return;
    const values = readDefaults();
    if (!values) return;
    const rows = entries().filter(row => !row.conflict);
    const preset = currentPreset(),
      custom = rows.filter(row =>
        ownRates(row.draft, preset, row.mode).some(item => item.standard !== null || adsDefault(values, row.mode)),
      );
    if (
      custom.length &&
      !window.confirm(
        `${custom.length === 1 ? "1 modelo tem" : custom.length + " modelos têm"} taxa própria (${custom
          .slice(0, 3)
          .map(row => row.draft.name || "sem nome")
          .join(", ")}${custom.length > 3 ? "…" : ""}). Aplicar os padrões troca essas taxas também. Continuar?`,
      )
    )
      return;
    let changed = 0;
    for (const row of rows) {
      const ads = adsDefault(values, row.mode) || {};
      for (const [field, text] of Object.entries({
        ...Object.fromEntries(Object.entries(values).filter(([field]) => field !== "ads" && field !== "adsPercent")),
        ...ads,
      })) {
        if (field === "affiliate" && !P.usesAffiliate(row.draft, row.mode)) continue;
        if ((row.draft[field] ?? "") !== text) {
          setField(row, field, text);
          changed++;
        }
      }
    }
    persist();
    renderRows();
    $("ws-defaults-status").textContent = changed
      ? `Padrões aplicados a ${rows.length} ${rows.length === 1 ? "linha" : "linhas"}. Clique em Salvar alterações para gravar.`
      : "As linhas já usam esses valores.";
  }
  function setField(row, field, value) {
    const edits = bucket(api.client.id),
      id = row.item.id;
    const entry = edits.get(id) || { id, mode: row.mode, originalHash: signature(row.item), values: {} };
    entry.values[field] = value;
    if (
      entry.originalHash &&
      fields.every(name => !(name in entry.values) || entry.values[name] === row.item.draft[name])
    )
      edits.delete(id);
    else edits.set(id, entry);
  }
  function onInput(event) {
    const control = event.target.closest("[data-ws-field]");
    if (!control) return;
    const container = control.closest("[data-ws-row], [data-ws-options-row], [data-ws-split-row]");
    const id = container.dataset.wsRow || container.dataset.wsOptionsRow || container.dataset.wsSplitRow;
    const row = findRow(id);
    if (!row || api.readOnly()) return;
    setField(
      row,
      control.dataset.wsField,
      control.dataset.wsField === "couponFunded" ? control.value === "true" : control.value,
    );
    // O mesmo campo aparece na planilha e no extrato: os dois mostram sempre o mesmo valor.
    for (const twin of document.querySelectorAll(
      `[data-ws-row="${CSS.escape(id)}"] [data-ws-field="${control.dataset.wsField}"], [data-ws-split-row="${CSS.escape(id)}"] [data-ws-field="${control.dataset.wsField}"]`,
    ))
      if (twin !== control && twin.tagName === "INPUT") twin.value = control.value;
    persist();
    paint(findRow(id));
    paintStatus();
  }
  function createRow() {
    const mode = modeNow(),
      preset = currentPreset();
    const base = {
      ...P.createDraft(mode, true),
      ...Object.fromEntries(["commission", "fixed", "tax", "affiliate"].map(field => [field, preset[field]])),
      pairs: "1",
      channel: preset.channel,
      preset: preset.id,
      ads: "0",
      shipping: mode === "live" ? "0" : "",
      coupon: "",
      couponType: "percent",
      couponFunded: false,
      ...adsDefault(preset, mode),
    };
    const id = P.uid();
    bucket(api.client.id).set(id, { id, mode, originalHash: null, base, values: {} });
    return id;
  }
  function newRow() {
    if (api.readOnly()) return;
    const id = createRow();
    selection.clear();
    search = "";
    $("ws-search").value = "";
    persist();
    renderRows();
    const input = document.querySelector(`[data-ws-row="${CSS.escape(id)}"] [data-ws-field="name"]`);
    input.scrollIntoView({ block: "center", inline: "nearest" });
    input.focus();
  }
  function saveAll() {
    if (!api || api.readOnly()) return false;
    const { count } = pendingSummary();
    if (!count) return true;
    if (!draftsCurrent()) {
      api.notify("Os rascunhos mudaram em outra janela. Confira antes de salvar.", "error");
      return false;
    }
    const values = defaultsDirty ? readDefaults() : null;
    if (defaultsDirty && !values) {
      $("ws-defaults").open = true;
      return false;
    }
    const next = copy({ clients: api.clients }),
      at = new Date().toISOString();
    for (const [id, rows] of pending) {
      if (!rows.size) continue;
      const client = next.clients.find(item => item.id === id);
      if (!client) {
        api.notify("Um cliente com alterações não foi encontrado. Nada foi salvo.", "error");
        return false;
      }
      for (const entry of rows.values()) {
        const result = prepareRows(next, id, [entry], at);
        if (!result.ok) {
          const mode = entry.mode === "marketplace" ? "marketplace" : "live";
          const saved = client[mode].find(item => item.id === entry.id);
          const draft = { ...(saved?.draft || entry.base), ...entry.values };
          const tab = CHANNELS.find(item => item.id === channelOf(draft, mode));
          api.notify(
            `${client.name} · ${tab?.label || draft.channel || "Sem canal"} · ${draft.name || "Nova linha"}. ${result.error} Nada foi salvo.`,
            "error",
          );
          return false;
        }
      }
    }
    if (!api.commitBatch(next.clients, values ? { id: channel, values } : null)) return false;
    defaultsDirty = false;
    pending.clear();
    confirmSaved();
    const cleaned = persist();
    if (values) {
      defaultsKey = "";
      paintChannel();
    }
    renderRows();
    if (!cleaned) {
      api.notify("Alterações salvas, mas a limpeza dos rascunhos falhou. Confira antes de fechar.", "error");
      return false;
    }
    api.notify(count === 1 ? "Alteração salva." : `${count} alterações salvas.`, "success");
    return true;
  }
  function save() {
    if (api.readOnly()) return false;
    const edits = [...bucket(api.client.id).values()];
    if (!edits.length) return true;
    // Validate all pending rows in their own sale mode, including drafts under removed tabs.
    // Unedited rows do not prevent saving an otherwise valid batch.
    const first = edits
      .map(edit => {
        const mode = edit.mode === "marketplace" ? "marketplace" : "live";
        const original = api.client[mode].find(item => item.id === edit.id);
        return {
          item: original || { id: edit.id },
          mode,
          draft: { ...(original?.draft || edit.base), ...edit.values },
          conflict: edit.originalHash ? !original || edit.originalHash !== signature(original) : Boolean(original),
        };
      })
      .find(row => row.conflict || !validate(row.draft, row.mode).valid);
    if (first) {
      const id = channelOf(first.draft, first.mode),
        tab = CHANNELS.find(item => item.id === id);
      if (id && enabledChannels(api.client).some(item => item.id === id)) {
        switchChannel(id);
        api.notify("Confira os campos indicados antes de salvar. As alterações continuam guardadas.", "error");
        const row = document.querySelector(`[data-ws-row="${CSS.escape(first.item.id)}"]`);
        (row?.querySelector('[aria-invalid="true"]') || row?.querySelector("[data-ws-discard]"))?.focus();
      } else {
        api.notify(
          tab
            ? `Uma alteração em ${tab.label} precisa de revisão. Adicione essa aba em Marketplaces para conferir. Seus rascunhos continuam guardados.`
            : "Uma alteração guardada não pôde ser conferida. Use Desfazer alterações para recuperar os valores salvos. Os rascunhos continuam guardados.",
          "error",
        );
      }
      return false;
    }
    if (!api.saveRows(edits)) return false;
    const fromButton = document.activeElement === $("ws-save");
    confirmSaved();
    bucket(api.client.id).clear();
    persist();
    renderRows();
    if (fromButton) $("ws-save-status").focus({ preventScroll: true });
    api.notify(`${edits.length} ${edits.length === 1 ? "precificação salva" : "precificações salvas"}.`, "success");
    return true;
  }
  /** Ctrl+S: guarda o que está nesta planilha. O que é de outro cliente fica para Salvar tudo. */
  function saveHere() {
    if (!api || api.readOnly()) return false;
    const here = bucket(api.client.id).size;
    if (here && !save()) return false;
    if (defaultsDirty) {
      $("ws-defaults").open = true;
      saveDefaults();
      return !defaultsDirty;
    }
    if (here) return true;
    const others = pendingSummary().clients.map(client => client.name);
    api.notify(
      others.length
        ? `Nada para salvar aqui. Há alterações pendentes em ${others.join(", ")}.`
        : "Tudo salvo. Não há alterações nesta planilha.",
    );
    return true;
  }
  async function discardAll() {
    if (
      !(await api.ask({
        title: "Desfazer alterações da planilha?",
        description: "As linhas voltam aos valores salvos. Novas linhas ainda não salvas serão removidas.",
        confirm: "Desfazer alterações",
        danger: true,
      }))
    )
      return;
    bucket(api.client.id).clear();
    persist();
    renderRows();
    $("ws-save-status").focus({ preventScroll: true });
  }
  function paintComparison() {
    if (!comparing || comparing.owner !== api.client.id) return;
    const review = compareChannels(api.client, comparing.id);
    if (!review) return;
    const { source, columns, candidates } = review;
    const name = source.item.draft.name,
      kit = source.kit === 1 ? "1 par" : source.kit + " pares";
    $("ws-compare-meta").textContent = `${name} · ${kit} · Valores salvos por venda.`;
    $("ws-compare-table").innerHTML = comparisonTable(columns);
    $("ws-compare-link").hidden = api.readOnly() || !candidates.length;
    $("ws-compare-candidate").replaceChildren(
      new Option("Escolha uma linha salva", ""),
      ...candidates.map(
        row =>
          new Option(
            `${CHANNELS.find(channel => channel.id === row.channel).title} · ${row.item.draft.name}${norm(row.item.draft.name) === norm(name) ? " (nome equivalente)" : ""}`,
            row.item.id,
          ),
      ),
    );
    $("ws-compare-confirm").disabled = true;
    $("ws-compare-status").textContent =
      columns.length === 1
        ? "Só há um canal vinculado para este kit. Copie o produto ou vincule uma linha existente."
        : "";
  }

  function openComparison(id) {
    if (!compareChannels(api.client, id)) {
      api.notify("Salve esta linha com a quantidade de pares antes de comparar.", "error");
      return;
    }
    comparing = { id, owner: api.client.id };
    $("ws-compare-link").open = false;
    paintComparison();
    $("ws-compare-dialog").showModal();
    $("ws-compare-close").focus();
  }

  function confirmComparisonLink() {
    if (!comparing || comparing.owner !== api.client.id || api.readOnly()) return;
    if (hasPending(api.client.id)) {
      $("ws-compare-status").textContent = "Salve os rascunhos deste cliente antes de vincular.";
      return;
    }
    const draftClients = copy(api.clients);
    const owner = draftClients.find(client => client.id === comparing.owner);
    if (!linkChannelRow(owner, comparing.id, $("ws-compare-candidate").value)) {
      $("ws-compare-status").textContent = "A linha selecionada não está mais disponível.";
      return;
    }
    if (api.commitBatch(draftClients, null)) {
      paintComparison();
      $("ws-compare-status").textContent = "Linha vinculada. Os preços foram preservados.";
      $("ws-compare-close").focus();
    }
  }

  function openChannelCopy() {
    if (api.readOnly() || !canSwitch()) return;
    const rows = entries().filter(row => selection.has(row.item.id));
    if (!rows.length) return;
    if (rows.some(row => row.edit || row.conflict)) {
      api.notify("Salve as linhas selecionadas antes de copiar para outro marketplace.", "error");
      return;
    }
    const targets = enabledChannels(api.client).filter(item => item.id !== channel);
    if (!targets.length) return;
    copying = {
      owner: api.client.id,
      from: channel,
      rows: rows.map(row => ({ id: row.item.id, mode: row.mode, hash: signature(row.item) })),
    };
    $("ws-copy-target").replaceChildren(...targets.map(item => new Option(item.title, item.id)));
    $("ws-copy-price").value = "blank";
    paintChannelCopy();
    $("ws-copy-dialog").showModal();
    $("ws-copy-target").focus();
  }

  function copyPlan() {
    if (!copying || api.readOnly() || api.client.id !== copying.owner || channel !== copying.from) return null;
    const target = enabledChannels(api.client).find(
      item => item.id === $("ws-copy-target").value && item.id !== channel,
    );
    if (!target) return null;
    const rowById = new Map(entries(false).map(row => [row.item.id, row]));
    const rows = copying.rows.map(entry => rowById.get(entry.id));
    if (rows.some((row, index) => !row || row.edit || row.conflict || signature(row.item) !== copying.rows[index].hash))
      return null;
    const preset = api.presetsOf(target.mode).find(item => item.id === target.id);
    if (!preset) return null;
    const drafts = bucket(copying.owner);
    const existing = api.client[target.mode].map(item => ({
      productId: productIdentity(item),
      draft: { ...item.draft, ...drafts.get(item.id)?.values },
    }));
    for (const entry of drafts.values()) {
      if (!entry.originalHash && entry.mode === target.mode)
        existing.push({ productId: productIdentity(entry), draft: { ...entry.base, ...entry.values } });
    }
    const inDestination = existing.filter(item => channelOf(item.draft, target.mode) === target.id);
    return {
      target,
      preset,
      copies: planChannelCopies(rows, target, preset, $("ws-copy-price").value, inDestination, readTarget()),
    };
  }

  function paintChannelCopy() {
    const status = $("ws-copy-status"),
      preview = $("ws-copy-preview"),
      plan = copyPlan();
    preview.replaceChildren();
    $("ws-copy-defaults").textContent = "";
    $("ws-copy-confirm").disabled = !plan || plan.copies.every(item => item.skipped);
    if (!plan) {
      status.textContent = "A seleção mudou. Feche esta janela e confira as linhas.";
      return;
    }
    const fields = DEFAULT_FIELDS.filter(
      field => field !== "affiliate" || P.usesAffiliate({ channel: plan.target.channel }, plan.target.mode),
    );
    const draft = plan.copies.find(item => item.draft)?.draft;
    const ads =
      draft &&
      (draft.adsPercent
        ? ` · Ads ${P.rate(P.parseBR(draft.adsPercent))}`
        : draft.ads
          ? ` · Ads ${P.money(Number(P.toCents(P.parseBR(draft.ads))))}`
          : "");
    $("ws-copy-defaults").textContent = copyDefaultsNote(plan.preset, fields, ads || "");
    for (const item of plan.copies) {
      const li = document.createElement("li");
      li.textContent = copyPreviewLine(item);
      preview.append(li);
    }
    const count = plan.copies.filter(item => !item.skipped).length;
    status.textContent = copyCountText(count, plan.copies.length - count);
  }

  function createChannelCopies(event) {
    event.preventDefault();
    const plan = copyPlan();
    if (!plan) {
      paintChannelCopy();
      return;
    }
    const edits = bucket(copying.owner),
      ids = [];
    for (const item of plan.copies) {
      if (item.skipped) continue;
      const id = P.uid();
      ids.push(id);
      edits.set(id, {
        id,
        productId: item.productId,
        mode: plan.target.mode,
        originalHash: null,
        base: item.draft,
        values: {},
      });
    }
    if (!ids.length) return;
    if (!persist()) {
      for (const id of ids) edits.delete(id);
      $("ws-copy-status").textContent = "Não foi possível guardar os rascunhos. Nenhuma cópia foi criada.";
      return;
    }
    $("ws-copy-dialog").close();
    switchChannel(plan.target.id, true);
    const first = document.querySelector(`[data-ws-row="${CSS.escape(ids[0])}"] [data-ws-field="price"]`);
    first?.focus();
    api.notify(
      ids.length === 1
        ? "Rascunho criado. Revise e salve a cópia."
        : `${ids.length} rascunhos criados. Revise e salve as cópias.`,
      "success",
    );
  }

  async function deleteSelected() {
    if (!selection.size || api.readOnly()) return;
    const ownerId = api.client.id;
    const rows = entries().filter(row => selection.has(row.item.id));
    const accepted = await api.ask({
      title: `Excluir ${rows.length === 1 ? "precificação selecionada" : rows.length + " precificações selecionadas"}?`,
      description: `${api.client.name}. ${rows.map(row => row.draft.name || "Nova linha").join(", ")}. Você poderá recuperar pelo botão Desfazer ou Ctrl+Z.`,
      confirm: rows.length === 1 ? "Excluir precificação" : `Excluir ${rows.length} precificações`,
      danger: true,
    });
    if (!accepted || api.client.id !== ownerId || api.readOnly()) return;
    const edits = bucket(ownerId);
    const removedDrafts = rows.filter(row => edits.has(row.item.id)).map(row => copy(edits.get(row.item.id)));
    const requests = rows.map(row => ({
      id: row.item.id,
      mode: row.mode,
      name: row.draft.name || "Nova linha",
      originalHash: row.edit ? row.edit.originalHash : signature(row.item),
    }));
    const restoreDrafts = () => {
      const target = bucket(ownerId);
      for (const entry of removedDrafts) if (!target.has(entry.id)) target.set(entry.id, copy(entry));
      if (!persist())
        api.notify(
          "Os rascunhos foram recuperados nesta janela, mas não puderam ser guardados. Salve as alterações antes de fechar.",
          "error",
        );
    };
    const previousDrafts = new Map(edits);
    const rollbackDrafts = () => {
      edits.clear();
      for (const [id, entry] of previousDrafts) edits.set(id, entry);
    };
    let detached = false;
    const detach = () => {
      for (const row of rows) edits.delete(row.item.id);
      if (persist()) {
        detached = true;
        return true;
      }
      rollbackDrafts();
      api.notify("Não foi possível atualizar os rascunhos. Nenhuma linha foi excluída.", "error");
      paintStatus();
      return false;
    };
    if (!(await api.deleteRows(requests, restoreDrafts, modeNow(), detach))) {
      if (detached) {
        rollbackDrafts();
        persist();
      }
      renderRows();
      return;
    }
    for (const row of rows) expanded.delete(row.item.id);
    selection.clear();
    renderRows();
    $("ws-new-row").focus({ preventScroll: true });
  }
  function openReport(affiliate = false) {
    const rows = entries().filter(row => !selection.size || selection.has(row.item.id));
    if (!rows.length) {
      api.notify("Inclua pelo menos um produto para gerar o PDF.", "error");
      return;
    }
    if (rows.some(row => row.conflict || !validate(row.draft, row.mode).valid)) {
      api.notify("Corrija as linhas indicadas antes de gerar o PDF.", "error");
      return;
    }
    const money = cents => esc(P.money(cents));
    const rate = text => esc(P.rate(P.parseBR(text) || 0));
    if (affiliate) {
      // O relatório para afiliados só leva estes campos: custo e margem nunca entram nele.
      const offers = rows.map(row => affiliateOffer(row.draft, row.mode));
      const headers = [
        "Produto",
        "Pares",
        "Preço original",
        "Preço de venda",
        "Cupom",
        "Cliente paga",
        "Comissão do afiliado (%)",
        "Comissão do afiliado (R$)",
      ];
      $("report-document").innerHTML =
        `<div class="ws-pdf ws-affiliate-pdf"><h1>Ofertas para afiliado</h1><p class="ws-pdf-context">${reportContext(esc(api.client.name), esc(current().title), new Date().toLocaleString("pt-BR"), offers.length)}</p>
        ${rows.some(row => row.edit) ? '<p class="ws-pdf-draft">Simulação de oferta.</p>' : ""}
        <table><thead><tr>${headers.map(label => `<th>${label}</th>`).join("")}</tr></thead><tbody>${offers
          .map(
            offer =>
              `<tr><th>${esc(offer.name)}</th><td>${offer.pairs}</td><td>${offer.originalPrice === null ? "—" : money(offer.originalPrice)}</td><td>${money(offer.price)}</td><td>${offer.coupon ? money(offer.coupon) : "Sem cupom"}</td><td>${money(offer.customerPrice)}</td><td>${esc(P.rate(offer.affiliateRate))}</td><td>${money(offer.affiliateValue)}</td></tr>`,
          )
          .join(
            "",
          )}</tbody></table><p class="ws-pdf-notes">Preço original informado como referência. O cupom é aplicado ao preço de venda. Comissão estimada por venda. Em kits, o preço e a comissão correspondem ao kit completo.</p></div>`;
    } else {
      const live = modeNow() === "live";
      const labels = [
        "Custo",
        "Preço de venda",
        "Preço original",
        "Comissão %",
        "Comissão R$",
        "Taxa fixa",
        "Plataforma",
        "Alíquota da empresa %",
        "Imposto R$",
        "Retorno¹",
        "Ads",
        ...(live ? [] : ["Frete"]),
        "Afiliado %",
        "Afiliado R$",
        "Lucro total",
        "Margem",
      ];
      const lines = rows.map(({ draft: d }) => {
        const r = P.calculate(d, modeNow()),
          pairs = P.pairsCount(d),
          reference = referencePrice(d),
          affiliated = P.usesAffiliate(d, modeNow());
        // [texto, pode sair quando nenhuma linha tem valor]
        const cells = [
          [money(r.cost)],
          [money(r.price)],
          [reference === null ? "—" : money(reference), reference === null],
          [rate(d.commission)],
          [money(r.commission)],
          [money(r.fixed), r.fixed === 0],
          [money(r.platform)],
          [rate(d.tax)],
          [money(r.tax)],
          [money(r.returnValue + r.affiliate)],
          [money(r.ads), r.ads === 0],
          ...(live ? [] : [[money(r.shipping), r.shipping === 0]]),
          [affiliated ? rate(d.affiliate) : "—", !affiliated || r.affiliate === 0],
          [money(r.affiliate), r.affiliate === 0],
          [money(r.profit) + (pairs > 1 ? `<small>${money(P.perPair(r, d).profit)}/par</small>` : "")],
          [esc(P.pct(r.margin))],
        ];
        return {
          head: `<th>${esc(d.name)}<small>${pairs} ${pairs === 1 ? "par" : "pares"}${r.coupon ? ` · cliente paga ${money(r.customerPrice)} · cupom pela ${d.couponFunded ? "plataforma" : "loja"}` : ""}</small></th>`,
          cells: cells.map(cell => cell[0]),
          blank: cells.map(cell => cell[1] === true),
        };
      });
      const shown = reportColumns(
        labels,
        lines.map(line => line.cells),
        lines.map(line => line.blank),
      );
      $("report-document").innerHTML =
        `<div class="ws-pdf"><h1>Precificação e margem</h1><p class="ws-pdf-context">${reportContext(esc(api.client.name), esc(current().title), new Date().toLocaleString("pt-BR"), rows.length)}</p>
        ${rows.some(row => row.edit) ? '<p class="ws-pdf-draft">Prévia com alterações ainda não salvas.</p>' : ""}
        <table><thead><tr>${["Produto / pares", ...shown.headers].map(label => `<th>${label}</th>`).join("")}</tr></thead><tbody>${shown.rows
          .map((cells, index) => `<tr>${lines[index].head}${cells.map(value => `<td>${value}</td>`).join("")}</tr>`)
          .join(
            "",
          )}</tbody></table><p class="ws-pdf-notes">${reportNote(live)}${esc(reportHiddenNote(shown.hidden))}</p></div>`;
    }
    $("report-dialog").classList.add("ws-report-dialog");
    $("report-dialog").classList.toggle("ws-affiliate-report", affiliate);
    $("report-title").textContent =
      `${affiliate ? "Relatório para afiliado" : "Relatório interno"} · ${api.client.name}`;
    reportReturnTitle = document.title;
    document.title = `${affiliate ? "Relatório para afiliado" : "Relatório interno"} - ${api.client.name}`;
    $("report-dialog").showModal();
  }
  /** Cola a partir da linha `id`, nos campos `columns`. Tudo vira rascunho; salvar continua com a pessoa. */
  function pasteTable(id, columns, text) {
    const grid = pastedGrid(text),
      shown = entries(),
      start = shown.findIndex(row => row.item.id === id);
    if (!grid || start < 0 || api.readOnly()) return false;
    const targets = shown.slice(start).map(row => row.item.id);
    const plan = planPaste(grid, { fields: columns, available: targets.length });
    if (!plan.ok) {
      api.notify(plan.error, "error");
      return false;
    }
    // Uma linha vazia no fim da cópia não cria produto sem nome.
    const rows = plan.rows.filter((values, index) => index < targets.length || values.length);
    let cells = 0,
      created = 0;
    for (const [index, values] of rows.entries()) {
      if (index >= targets.length) {
        targets.push(createRow());
        created++;
      }
      const row = findRow(targets[index]);
      for (const { field, value } of values) {
        if (field === "affiliate" && !P.usesAffiliate(row.draft, row.mode)) continue;
        setField(findRow(targets[index]), field, value);
        cells++;
      }
    }
    persist();
    renderRows();
    api.notify(
      `${cells} ${cells === 1 ? "célula colada" : "células coladas"} em ${rows.length} ${rows.length === 1 ? "linha" : "linhas"}${created ? `, ${created} ${created === 1 ? "nova" : "novas"}` : ""}. Confira e salve.`,
    );
    return true;
  }
  function onPaste(event) {
    const field = event.target.dataset?.wsField,
      isDefault = event.target.id?.startsWith("ws-def-");
    const text = event.clipboardData?.getData("text") ?? "";
    const tr = field && event.target.closest("tr[data-ws-row]");
    if (tr && pastedGrid(text)) {
      event.preventDefault();
      const columns = [...tr.querySelectorAll("input[data-ws-field]")]
        .filter(input => input.getClientRects().length)
        .map(input => input.dataset.wsField);
      pasteTable(tr.dataset.wsRow, columns.slice(columns.indexOf(field)), text);
      return;
    }
    if (!(isDefault || (field && field !== "name")) || !severalNumbers(text)) return;
    event.preventDefault();
    api.notify("Há mais de um número no que foi copiado. Cole um valor por vez.", "error");
  }
  function bind() {
    $("area-excel").addEventListener("input", onInput);
    $("area-excel").addEventListener("paste", onPaste);
    $("ws-new-row").addEventListener("click", newRow);
    $("ws-channel-tabs").addEventListener("click", event => {
      const button = event.target.closest("[data-ws-channel]");
      if (!button || button.dataset.wsChannel === channel) return;
      switchChannel(button.dataset.wsChannel, true);
    });
    $("ws-channel-tabs").addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || !event.target.closest("[data-ws-channel]"))
        return;
      const ids = enabledChannels(api.client).map(item => item.id),
        index = ids.indexOf(channel);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? ids.length - 1
            : (index + (event.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
      event.preventDefault();
      switchChannel(ids[next], true);
    });
    if ($("ws-manage-channels")) {
      $("ws-manage-channels").addEventListener("click", openChannels);
      $("channels-save").addEventListener("click", saveChannels);
      $("channels-cancel").addEventListener("click", () => $("channels-dialog").close());
      $("channels-list").addEventListener("change", () => {
        $("channels-error").textContent = "";
      });
      $("channels-dialog").addEventListener("close", () => {
        channelsOwner = null;
        const target = channelsReturnToTab
          ? document.querySelector(`[data-ws-channel="${CSS.escape(channel)}"]`)
          : $("ws-manage-channels");
        channelsReturnToTab = false;
        target?.focus({ preventScroll: true });
      });
    }
    for (const id of ["ws-def-ads", "ws-def-ads-unit"])
      $(id).addEventListener("input", () => {
        defaultsDirty = true;
        paintStatus();
        $("ws-defaults-status").textContent = "";
      });
    for (const field of DEFAULT_FIELDS)
      $("ws-def-" + field).addEventListener("input", () => {
        defaultsDirty = true;
        paintStatus();
        $("ws-defaults-status").textContent = "";
        $("ws-defaults-summary").textContent = "Valores digitados ainda não guardados.";
      });
    // O clique (também por Enter ou Espaço) chega antes de o quadro abrir ou fechar.
    $("ws-defaults-toggle").addEventListener("click", () =>
      api.setViewChoice("padroes", $("ws-defaults").open ? "fechado" : "aberto"),
    );
    $("ws-unplaced-save").addEventListener("click", placeRows);
    $("ws-defaults-save").addEventListener("click", saveDefaults);
    $("ws-defaults-apply").addEventListener("click", applyDefaults);
    $("ws-save").addEventListener("click", save);
    $("ws-save-all").addEventListener("click", () => {
      if (saveAll()) $("ws-save-status").focus({ preventScroll: true });
    });
    $("ws-discard-all").addEventListener("click", discardAll);
    // Esc fecha o que estiver aberto por cima da planilha, mesmo com o foco fora dele.
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      const last = [...opened].at(-1);
      if ($("ws-review").open) {
        $("ws-review").open = false;
        $("ws-review-title").focus();
      } else if (last) closeSplit(last);
      else return;
      event.preventDefault();
    });
    $("ws-pdf").addEventListener("click", () => openReport());
    $("ws-report-selected").addEventListener("click", () => openReport());
    $("ws-affiliate-pdf").addEventListener("click", () => openReport(true));
    $("ws-delete-selected").addEventListener("click", deleteSelected);
    $("ws-clear-selection").addEventListener("click", () => {
      selection.clear();
      paintSelection();
    });
    $("ws-select-all").addEventListener("change", event => {
      selection.clear();
      if (event.target.checked) entries().forEach(row => selection.add(row.item.id));
      paintSelection();
    });
    $("ws-body").addEventListener("change", event => {
      const control = event.target.closest("[data-ws-select]");
      if (!control) return;
      if (control.checked) selection.add(control.dataset.wsSelect);
      else selection.delete(control.dataset.wsSelect);
      paintSelection();
    });
    $("ws-copy-channel").addEventListener("click", openChannelCopy);
    $("ws-copy-target").addEventListener("change", paintChannelCopy);
    $("ws-copy-price").addEventListener("change", paintChannelCopy);
    $("ws-copy-form").addEventListener("submit", createChannelCopies);
    $("ws-copy-cancel").addEventListener("click", () => $("ws-copy-dialog").close());
    $("ws-copy-dialog").addEventListener("close", () => {
      copying = null;
    });
    $("ws-scroll-columns").addEventListener("click", () => {
      const scroll = document.querySelector(".ws-scroll");
      scroll.scrollTo({
        left: scroll.scrollLeft > 50 ? 0 : scroll.scrollWidth - scroll.clientWidth,
        behavior: "smooth",
      });
    });
    const scroller = document.querySelector(".ws-scroll");
    scroller.addEventListener(
      "scroll",
      event => {
        $("ws-scroll-columns").textContent = event.target.scrollLeft > 50 ? "Voltar ao preço" : "Ver taxas e afiliado";
        paintScrollEdges();
        // Sem o evento de fim de rolagem, espera a rolagem parar.
        if (!("onscrollend" in scroller)) {
          clearTimeout(alignTimer);
          alignTimer = setTimeout(alignColumns, 150);
        }
      },
      { passive: true },
    );
    scroller.addEventListener("scrollend", alignColumns, { passive: true });
    $("ws-body").addEventListener("focusin", event => {
      const holder = event.target.closest(
        "[data-ws-row], [data-ws-split-row], [data-ws-goal-row], [data-ws-options-row]",
      );
      if (holder)
        lastRow =
          holder.dataset.wsRow || holder.dataset.wsSplitRow || holder.dataset.wsGoalRow || holder.dataset.wsOptionsRow;
    });
    $("ws-back-summary").addEventListener("click", () => {
      api.setViewChoice("colunas", "resumo");
      paintColumns();
      const tr = lastRow && document.querySelector(`[data-ws-row="${CSS.escape(lastRow)}"]`);
      if (tr) {
        tr.scrollIntoView({ block: "center" });
        tr.querySelector("[data-ws-split]").focus();
      } else document.querySelector('[data-ws-columns="resumo"]').focus();
    });
    $("ws-columns").addEventListener("click", event => {
      const button = event.target.closest("[data-ws-columns]");
      if (!button) return;
      api.setViewChoice("colunas", button.dataset.wsColumns === "resumo" ? "resumo" : "todas");
      paintColumns();
    });
    $("ws-copy-client").addEventListener("click", () => api.copyClient(api.client.id));
    $("ws-target").addEventListener("input", () => {
      api.setViewChoice("margem", $("ws-target").value);
      if (belowOnly) renderRows();
      else {
        entries().forEach(paint);
        paintStatus();
      }
    });
    $("ws-sort").addEventListener("change", event => {
      sortOrder = event.target.value;
      api.setViewChoice("ordenar", sortOrder);
      renderRows();
    });
    $("ws-below-only").addEventListener("change", event => {
      belowOnly = event.target.checked;
      renderRows();
    });
    $("ws-compare-close").addEventListener("click", () => $("ws-compare-dialog").close());
    $("ws-compare-dialog").addEventListener("close", () => {
      comparing = null;
    });
    $("ws-compare-candidate").addEventListener("change", event => {
      $("ws-compare-confirm").disabled = !event.target.value;
    });
    $("ws-compare-confirm").addEventListener("click", confirmComparisonLink);
    $("ws-search").addEventListener("input", event => {
      selection.clear();
      search = event.target.value;
      renderRows();
    });
    $("ws-client-tabs").addEventListener("click", event => {
      const button = event.target.closest("[data-ws-client]");
      if (button) {
        search = "";
        $("ws-search").value = "";
        api.switchClient(button.dataset.wsClient);
      }
    });
    $("ws-body").addEventListener("click", event => {
      const goalRow = event.target.closest("[data-ws-goal-row]");
      if (goalRow) {
        const id = goalRow.dataset.wsGoalRow;
        if (event.target.closest("[data-ws-goal-apply]")) useGoal(id, false);
        else if (event.target.closest("[data-ws-goal-copy]")) useGoal(id, true);
        else if (event.target.closest("[data-ws-goal-cancel]")) closeGoal(id);
        return;
      }
      const compare = event.target.closest("[data-ws-compare]");
      if (compare) {
        openComparison(compare.closest("[data-ws-row]").dataset.wsRow);
        return;
      }
      const goalCell = event.target.closest("[data-ws-goal]");
      if (goalCell) {
        openGoal(goalCell.closest("[data-ws-row]").dataset.wsRow, goalCell.dataset.wsGoal);
        return;
      }
      const rates = event.target.closest("[data-ws-edit-rates]");
      if (rates) {
        const id = rates.closest("[data-ws-split-row]").dataset.wsSplitRow;
        api.setViewChoice("colunas", "todas");
        paintColumns();
        const field = document.querySelector(`[data-ws-row="${CSS.escape(id)}"] [data-ws-field="commission"]`);
        field.scrollIntoView({ block: "nearest", inline: "center" });
        field.focus();
        return;
      }
      // Fecha o extrato e volta para a linha, do jeito que estava antes de abrir.
      const close = event.target.closest("[data-ws-split-close]");
      if (close) {
        closeSplit(close.closest("[data-ws-split-row]").dataset.wsSplitRow);
        return;
      }
      // Clique fora do painel (na área escurecida) também fecha.
      if (event.target.matches("[data-ws-split-row] > td")) {
        closeSplit(event.target.parentElement.dataset.wsSplitRow);
        return;
      }
      const tr = event.target.closest("[data-ws-row]");
      if (!tr) return;
      const id = tr.dataset.wsRow;
      if (event.target.closest("[data-ws-options]")) {
        if (expanded.has(id)) expanded.delete(id);
        else expanded.add(id);
        const options = document.getElementById(`ws-options-${id}`);
        options.hidden = !expanded.has(id);
        event.target.setAttribute("aria-expanded", String(expanded.has(id)));
        if (expanded.has(id)) {
          document.querySelector(".ws-scroll").scrollLeft = 0;
          options.querySelector("select").focus();
        }
      }
      if (event.target.closest("[data-ws-split]")) {
        if (opened.has(id)) closeSplit(id);
        else openSplit(id);
      }
      // Clicar na linha, fora dos campos e botões, abre o raio-X dela.
      else if (!event.target.closest("input, select, button, a, label, [data-ws-goal]")) openSplit(id);
      if (event.target.closest("[data-ws-discard]")) {
        bucket(api.client.id).delete(id);
        persist();
        renderRows();
      }
    });
    $("ws-body").addEventListener("input", event => {
      const goalRow = event.target.closest("[data-ws-goal-row]");
      if (!goalRow) return;
      const id = goalRow.dataset.wsGoalRow,
        state = goals.get(id);
      if (!state) return;
      if (event.target.matches("[data-ws-goal-value]")) state.text = event.target.value;
      if (event.target.matches("[data-ws-goal-kind]")) {
        state.kind = event.target.value;
        const r = P.calculate(findRow(id).draft, findRow(id).mode);
        state.text = r.valid
          ? P.formatBR(state.kind === "profit" ? r.profit / 100 : Math.round(r.margin * 10) / 10)
          : "";
        goalRow.querySelector("[data-ws-goal-value]").value = state.text;
      }
      paintGoal(findRow(id));
    });
    $("ws-body").addEventListener("keydown", event => {
      if (event.key === "Escape" && event.target.closest("[data-ws-split-row]")) {
        event.preventDefault();
        closeSplit(event.target.closest("[data-ws-split-row]").dataset.wsSplitRow);
        return;
      }
      const goalRow = event.target.closest("[data-ws-goal-row]");
      if (goalRow && event.key === "Escape") {
        event.preventDefault();
        closeGoal(goalRow.dataset.wsGoalRow);
        return;
      }
      if (goalRow && event.key === "Enter" && event.target.matches("[data-ws-goal-value]")) {
        event.preventDefault();
        useGoal(goalRow.dataset.wsGoalRow, event.ctrlKey);
        return;
      }
      if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-ws-goal]")) {
        event.preventDefault();
        openGoal(event.target.closest("[data-ws-row]").dataset.wsRow, event.target.dataset.wsGoal);
        return;
      }
      if (event.key === "Enter" && event.target.matches('input:not([type="checkbox"])')) {
        event.preventDefault();
        if (event.ctrlKey) {
          save();
          return;
        }
        const inputs = [...$("ws-body").querySelectorAll('input:not([type="checkbox"]),select')].filter(
          input => input.getClientRects().length,
        );
        const index = inputs.indexOf(event.target);
        inputs[index + (event.shiftKey ? -1 : 1)]?.focus();
      }
    });
    $("report-dialog").addEventListener("close", () => {
      $("report-dialog").classList.remove("ws-report-dialog", "ws-affiliate-report");
      $("report-title").textContent = "Prévia do relatório";
      if (reportReturnTitle !== null) {
        document.title = reportReturnTitle;
        reportReturnTitle = null;
      }
    });
    window.addEventListener("pagehide", persist);
    // O zoom muda a largura da barra de rolagem; o menu lateral e a barra vertical mudam a da planilha.
    window.addEventListener("resize", () => {
      barWidth = null;
      measureScroll();
    });
    if (typeof ResizeObserver === "function")
      new ResizeObserver(() => requestAnimationFrame(measureScroll)).observe(document.querySelector(".ws-scroll"));
  }
  root.PricingWorksheet = {
    show,
    bind,
    comparisonTable,
    fitColumns,
    alignedScroll,
    hasPending,
    pendingAny,
    pendingSummary,
    hasUnstoredDrafts,
    saveAll,
    saveHere,
    pasteTable,
    canSwitch,
    detachDrafts,
    restoreClientDrafts,
    reloadDrafts,
  };
  if (typeof module === "object" && module.exports) module.exports = root.PricingWorksheet;
})(globalThis);
