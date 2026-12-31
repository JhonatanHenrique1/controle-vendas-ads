(function (root) {
  "use strict";
  const KEY = "precificador-rapido.v1";
  // Chaves separadas: o formato do histórico salvo (versão 1) continua igual.
  const META_KEY = "precificador-rapido.meta.v1";
  const DRAFTS_KEY = "precificador-rapido.rascunhos.v1";
  const PRESETS_KEY = "precificador-rapido.presets.v1";
  // Marca gravada enquanto um backup é aplicado, para concluir ou desfazer uma importação interrompida.
  const IMPORT_KEY = "precificador-rapido.importacao.v1";
  const LOCAL_DRAFT_KEYS = ["precificador-rapido.planilha-live.v1", DRAFTS_KEY, "precificador-rapido.simulacoes.v1"];
  const PRESET_FIELDS = ["commission", "fixed", "tax", "affiliate"];
  const BACKUP_FORMAT = "precificador-rapido-backup";
  const BACKUP_VERSION = 1;
  const BACKUP_MAX_CHARS = 64 * 1024 * 1024;
  const DAMAGED_WARNING =
    "Não foi possível ler o histórico salvo neste computador. Ele foi preservado sem alterações e nada será gravado nesta sessão. Os clientes mostrados abaixo são dados de demonstração, não os seus.";
  // Com uma importação pela metade, a próxima abertura poderia desfazer o que fosse salvo: a gravação pausa.
  const PENDING_WARNING =
    "Uma importação ficou pela metade e ainda não pôde ser concluída nem desfeita (o espaço pode estar cheio). Para não perder nada, a gravação foi pausada: feche e reabra o aplicativo para terminar a recuperação.";
  let writable = true;
  let warning = "";
  let lastSaved = null;
  let damagedText = null; // texto original de um histórico ilegível (fica na memória, nunca é regravado)
  let contentPrint = null; // impressão digital do que está salvo agora (histórico + taxas)
  let lastChange = null; // última mudança do conteúdo salvo nesta sessão
  let metaFailed = false; // falhou ao gravar os metadados: a situação do backup não é confiável
  let importRecovery = null; // como terminou, na abertura, uma importação interrompida
  let failpoint = null; // só nos testes: simula o programa fechando no meio de uma etapa

  function crashPoint(name) {
    if (failpoint !== name) return;
    failpoint = null;
    const error = new Error("Falha simulada em " + name);
    error.simulatedCrash = true;
    throw error;
  }

  function validStore(value) {
    return (
      value &&
      value.version === 1 &&
      Array.isArray(value.clients) &&
      value.clients.length > 0 &&
      value.clients.every(
        client =>
          client &&
          typeof client.id === "string" &&
          typeof client.name === "string" &&
          ["live", "marketplace"].every(
            mode =>
              Array.isArray(client[mode]) &&
              client[mode].every(
                item =>
                  item &&
                  typeof item.id === "string" &&
                  typeof item.updatedAt === "string" &&
                  Number.isFinite(Date.parse(item.updatedAt)) &&
                  item.draft &&
                  typeof item.draft.name === "string",
              ),
          ),
      ) &&
      value.clients.some(client => client.id === value.activeClientId)
    );
  }
  function uniqueIds(value) {
    const seen = new Set();
    for (const client of value.clients) {
      if (seen.has("c:" + client.id)) return false;
      seen.add("c:" + client.id);
      for (const mode of ["live", "marketplace"])
        for (const item of client[mode]) {
          if (seen.has("i:" + item.id)) return false;
          seen.add("i:" + item.id);
        }
    }
    return true;
  }

  // ---- Conferência de um backup importado ---------------------------------------------------------
  // O que um backup antigo pode trazer de diferente:
  //  * sem "image" e "preset" (não há foto; o canal define as taxas);
  //  * sem os campos que ainda não existiam: "shipping" em Live; "affiliate", "coupon",
  //    "couponType" e "couponFunded" nos marketplaces;
  //  * texto vazio, que vale como "não informado", igual à tela; o item precisa continuar calculando;
  //  * canal "TikTok Shop" em Live, nome antigo de "TikTok Live";
  //  * campos desconhecidos, que são mantidos como vieram.
  // Qualquer outra falta ou tipo errado recusa a importação e diz o item e o campo.
  const ALWAYS_TEXT = ["name", "channel", "cost", "price", "commission", "fixed", "tax", "ads"];
  const MODE_TEXT = { live: ["affiliate", "coupon"], marketplace: ["shipping"] };
  const FIELD_NAMES = {
    name: "o nome do produto",
    channel: "o canal",
    cost: "o custo",
    price: "o preço",
    commission: "a comissão",
    fixed: "a taxa fixa",
    tax: "o imposto",
    ads: "o custo de Ads",
    adsPercent: "o Ads em porcentagem",
    affiliate: "a comissão do afiliado",
    coupon: "o cupom",
    shipping: "o frete",
    image: "a foto",
    preset: "o preset",
  };
  const IMAGE_DATA = /^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/i;
  function isWebAddress(value) {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
    } catch (_) {
      return false;
    }
  }
  function itemProblems(item, mode, place) {
    const draft = item.draft,
      problems = [];
    for (const field of [...ALWAYS_TEXT, ...MODE_TEXT[mode]]) {
      if (!(field in draft)) problems.push(`${place}: falta ${FIELD_NAMES[field]}`);
      else if (typeof draft[field] !== "string" || draft[field].length > 200)
        problems.push(`${place}: ${FIELD_NAMES[field]} não está em formato de texto válido`);
    }
    // Backup antigo do TikTok Shop pode não ter afiliado: vale zero, ainda não conferido.
    if (
      mode === "marketplace" &&
      root.Pricing.usesAffiliate(draft, mode) &&
      "affiliate" in draft &&
      (typeof draft.affiliate !== "string" || draft.affiliate.length > 200)
    ) {
      problems.push(`${place}: a comissão do afiliado não está em formato de texto válido`);
    }
    if ("partnerCommission" in draft && typeof draft.partnerCommission !== "boolean")
      problems.push(place + ": opção de comissão de parceiro inválida");
    if ("originalPrice" in draft && (typeof draft.originalPrice !== "string" || draft.originalPrice.length > 200))
      problems.push(place + ": o preço original não está em formato de texto válido");
    if (typeof draft.originalPrice === "string" && draft.originalPrice.trim()) {
      const originalPrice = root.Pricing.parseBR(draft.originalPrice);
      if (originalPrice === null || originalPrice < 0 || root.Pricing.toCents(originalPrice) === null)
        problems.push(place + ": o preço original deve ser um valor válido e não negativo");
    }
    if (
      ["sku", "adsPercent"].some(
        field => field in draft && (typeof draft[field] !== "string" || draft[field].length > 200),
      )
    )
      problems.push(place + ": SKU ou percentual de Ads inválido");
    if ("pairs" in draft && root.Pricing.pairsCount(draft) === null)
      problems.push(`${place}: a quantidade deve ser texto de 1 a 4 pares`);
    if (mode === "live") {
      if (!("couponType" in draft)) problems.push(`${place}: falta o tipo de cupom`);
      else if (draft.couponType !== "percent" && draft.couponType !== "fixed")
        problems.push(`${place}: tipo de cupom inválido`);
      if (!("couponFunded" in draft)) problems.push(`${place}: falta quem paga o cupom`);
      else if (typeof draft.couponFunded !== "boolean")
        problems.push(`${place}: “quem paga o cupom” precisa ser verdadeiro ou falso, não texto`);
    }
    if ("image" in draft) {
      if (typeof draft.image !== "string") problems.push(`${place}: a foto não está em formato de texto`);
      else if (draft.image && !IMAGE_DATA.test(draft.image) && !isWebAddress(draft.image))
        problems.push(`${place}: a foto está em um formato não reconhecido`);
    }
    if ("preset" in draft && typeof draft.preset !== "string")
      problems.push(`${place}: o preset não está em formato de texto`);
    if (!problems.length) {
      if (!draft.name.trim()) problems.push(`${place}: o nome do produto está vazio`);
      const result = root.Pricing.calculate(draft, mode);
      if (!result.valid)
        problems.push(`${place}: ${Object.values(result.errors)[0] || "os valores não formam um cálculo válido"}`);
    }
    return problems;
  }
  function storeProblems(store) {
    const problems = [];
    for (const client of store.clients) {
      if (!client.name.trim()) problems.push(`Um cliente está sem nome`);
      checkClientRates(client.rateOverrides).problems.forEach(problem =>
        problems.push(`Cliente “${client.name}”: ${problem}`),
      );
      for (const mode of ["live", "marketplace"])
        for (const item of client[mode]) {
          const label = item.draft.name.trim() || "sem nome";
          problems.push(
            ...itemProblems(
              item,
              mode,
              `Cliente “${client.name}”, ${mode === "live" ? "Live" : "Marketplaces"}, “${label}”`,
            ),
          );
        }
    }
    return problems;
  }

  // FNV-1a hash of a text: cheap way to tell whether stored content changed.
  function hashText(text) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16) + ":" + text.length;
  }
  // Clientes salvos mais as taxas próprias: mostra se algo mudou desde o último backup.
  function fingerprint(store, presets = readPresets()) {
    return hashText(JSON.stringify(store.clients) + (Object.keys(presets).length ? JSON.stringify(presets) : ""));
  }

  function readJSON(key) {
    try {
      const raw = root.localStorage.getItem(key);
      return raw === null ? null : JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }
  function writeJSON(key, value) {
    try {
      if (value === null) root.localStorage.removeItem(key);
      else root.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_) {
      return false;
    }
  }
  function readMeta() {
    const meta = readJSON(META_KEY);
    return meta && typeof meta === "object" && !Array.isArray(meta) ? meta : {};
  }
  // Os metadados levam a impressão digital do que está salvo de verdade: uma gravação que falha
  // não deixa uma impressão antiga fazendo o backup parecer em dia.
  function writeMeta(patch) {
    const next = Object.assign(
      readMeta(),
      contentPrint ? { fingerprint: contentPrint } : {},
      lastChange ? { lastChangeAt: lastChange } : {},
      patch,
    );
    const ok = writeJSON(META_KEY, next);
    metaFailed = !ok;
    return ok;
  }
  function noteContent(print) {
    if (print === contentPrint) return false;
    contentPrint = print;
    lastChange = new Date().toISOString();
    return true;
  }

  // ---- Presets -------------------------------------------------------------------------------
  function knownPresets() {
    return new Map(
      ["live", "marketplace"].flatMap(mode =>
        root.Pricing.presets[mode]
          .filter(preset => preset.label !== "Personalizado")
          .map(preset => [preset.id, preset.label]),
      ),
    );
  }
  // Motivo para recusar as taxas de um canal, ou null quando são válidas.
  function presetProblem(id, entry, known = knownPresets()) {
    if (!known.has(id)) return `preset “${id}” não existe nesta versão do aplicativo`;
    const label = known.get(id);
    if (!entry || typeof entry !== "object") return `preset ${label}: formato inválido`;
    for (const field of PRESET_FIELDS) {
      if (typeof entry[field] !== "string" || entry[field].length > 20)
        return `preset ${label}: falta ${FIELD_NAMES[field]}`;
      const number = root.Pricing.parseBR(entry[field]);
      if (number == null || number < 0 || (field !== "fixed" && number > 100))
        return `preset ${label}: ${FIELD_NAMES[field]} fora do limite`;
    }
    if (typeof entry.revisadoEm !== "string" || !Number.isFinite(Date.parse(entry.revisadoEm)))
      return `preset ${label}: data de revisão inválida`;
    return null;
  }
  function checkPresets(value) {
    const clean = {},
      problems = [];
    if (value === null || value === undefined) return { clean, problems };
    if (typeof value !== "object" || Array.isArray(value))
      return { clean, problems: ["os presets do backup não estão no formato esperado"] };
    const known = knownPresets();
    for (const [id, entry] of Object.entries(value)) {
      const problem = presetProblem(id, entry, known);
      if (problem) problems.push(problem);
      else
        clean[id] = {
          commission: entry.commission,
          fixed: entry.fixed,
          tax: entry.tax,
          affiliate: entry.affiliate,
          revisadoEm: entry.revisadoEm,
        };
    }
    return { clean, problems };
  }
  // Taxas gravadas pelo próprio app: uma entrada inválida é só ignorada.
  function sanitizePresets(value) {
    return checkPresets(value).clean;
  }
  function samePresets(a, b) {
    const canonical = presets =>
      JSON.stringify(
        Object.keys(presets)
          .sort()
          .map(id => [id, presets[id]]),
      );
    return canonical(a) === canonical(b);
  }
  function readPresets() {
    const value = readJSON(PRESETS_KEY);
    return sanitizePresets(value && value.versao === 1 ? value.presets : null);
  }
  function writePresets(clean) {
    return writeJSON(PRESETS_KEY, Object.keys(clean).length ? { versao: 1, presets: clean } : null);
  }
  function savePresets(presets, store) {
    if (!writable) throw new Error("A gravação está desativada nesta sessão. O preset não foi salvo.");
    const clean = sanitizePresets(presets);
    if (!writePresets(clean))
      throw new Error("Não foi possível salvar o preset: o espaço pode estar cheio. O preset anterior foi mantido.");
    if (noteContent(fingerprint(store, clean))) writeMeta({});
    return clean;
  }
  // As taxas do cliente ficam no cadastro dele: exportar, restaurar e excluir levam tudo junto.
  function checkClientRates(value) {
    const clean = {},
      problems = [];
    if (value === undefined) return { clean, problems };
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { clean, problems: ["as taxas do cliente estão em um formato inválido"] };
    }
    const P = root.Pricing;
    const known = new Map(
      ["live", "marketplace"].flatMap(mode =>
        P.presets[mode].filter(preset => preset.label !== "Personalizado").map(preset => [preset.id, { preset, mode }]),
      ),
    );
    for (const [id, entry] of Object.entries(value)) {
      const channel = known.get(id);
      if (!channel || !entry || typeof entry !== "object" || Array.isArray(entry)) {
        problems.push(`taxas do cliente para “${id}” em formato inválido`);
        continue;
      }
      const fields = Object.keys(entry).filter(key => key !== "revisadoEm");
      // Ads do padrão: em reais por venda em qualquer canal; em porcentagem do preço só nos marketplaces.
      const allowed = [
        ...PRESET_FIELDS.slice(0, 3),
        ...(P.usesAffiliate(channel.preset, channel.mode) ? ["affiliate"] : []),
        "ads",
        ...(channel.mode === "marketplace" ? ["adsPercent"] : []),
      ];
      const badField = fields.find(field => {
        const text = entry[field];
        if (!allowed.includes(field) || typeof text !== "string" || text.length > 20) return true;
        const number = P.parseBR(text);
        return (
          number == null ||
          number < 0 ||
          (field === "fixed" || field === "ads" ? !Number.isSafeInteger(Math.round(number * 100)) : number > 100)
        );
      });
      if (
        !fields.length ||
        badField !== undefined ||
        typeof entry.revisadoEm !== "string" ||
        !Number.isFinite(Date.parse(entry.revisadoEm))
      ) {
        problems.push(
          `taxas do cliente para ${channel.preset.label} inválidas${badField ? ` (${FIELD_NAMES[badField] || badField})` : ""}`,
        );
        continue;
      }
      clean[id] = { ...entry };
    }
    return { clean, problems };
  }

  // Taxas de exemplo, com as revisadas pela pessoa por cima.
  function effectivePresets(mode, own = readPresets(), clientRates) {
    const { clean } = checkClientRates(clientRates);
    return root.Pricing.presets[mode].map(preset => {
      const general = own[preset.id],
        scoped = clean[preset.id];
      return {
        ...preset,
        ...general,
        ...scoped,
        own: Boolean(general || scoped),
        generalOwn: Boolean(general),
        clientRates: scoped,
      };
    });
  }
  // ---- Importação interrompida --------------------------------------------------------------------
  function validLocalDrafts(value, complete = false) {
    return (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.entries(value).every(
        ([key, text]) => LOCAL_DRAFT_KEYS.includes(key) && (text === null || typeof text === "string"),
      ) &&
      (!complete || LOCAL_DRAFT_KEYS.every(key => Object.hasOwn(value, key)))
    );
  }
  function readLocalDrafts() {
    return Object.fromEntries(LOCAL_DRAFT_KEYS.map(key => [key, root.localStorage.getItem(key)]));
  }
  // Os valores já são texto JSON: serializar de novo estragaria os rascunhos.
  function writeLocalDrafts(values) {
    try {
      for (const key of LOCAL_DRAFT_KEYS) {
        if (root.localStorage.getItem(key) === values[key]) continue;
        if (values[key] === null) root.localStorage.removeItem(key);
        else root.localStorage.setItem(key, values[key]);
      }
      return true;
    } catch (_) {
      return false;
    }
  }
  // Decide pelo que está gravado: histórico já trocado, conclui; histórico intacto, desfaz as taxas e
  // os rascunhos; qualquer outra situação, deixa tudo como está.
  function recoverImport(rawNow) {
    const marker = readJSON(IMPORT_KEY);
    if (!marker) return null;
    const info = {
      arquivo: marker.origem && typeof marker.origem.arquivo === "string" ? marker.origem.arquivo : "",
      exportadoEm: marker.origem && typeof marker.origem.exportadoEm === "string" ? marker.origem.exportadoEm : "",
      copiaSeguranca: typeof marker.copiaSeguranca === "string" ? marker.copiaSeguranca : "",
      copiaDanificada: typeof marker.copiaDanificada === "string" ? marker.copiaDanificada : "",
    };
    if (marker.versao !== 1 || typeof marker.historicoAntes !== "string" || typeof marker.historicoNovo !== "string")
      return { status: "desconhecida", ...info };
    const managedDrafts = Object.hasOwn(marker, "rascunhosAntes") || Object.hasOwn(marker, "rascunhosNovos");
    if (
      managedDrafts &&
      (!validLocalDrafts(marker.rascunhosAntes, true) || !validLocalDrafts(marker.rascunhosNovos, true))
    )
      return { status: "desconhecida", ...info };
    const now = hashText(rawNow === null || rawNow === undefined ? "" : rawNow);
    if (now === marker.historicoNovo) {
      const presets = sanitizePresets(marker.presetsNovos);
      if (!samePresets(readPresets(), presets) && !writePresets(presets)) return { status: "pendente", ...info };
      crashPoint("recuperacao-presets");
      if (managedDrafts) {
        if (!writeLocalDrafts(marker.rascunhosNovos)) return { status: "pendente", ...info };
        crashPoint("recuperacao-rascunhos");
      } else if (!info.copiaDanificada) {
        // Legacy imports discarded form drafts; damaged-history restores kept them.
        if (readDrafts() !== null) info.rascunhosDescartados = true;
        if (!writeJSON(DRAFTS_KEY, null)) return { status: "pendente", ...info };
      }
      let store = null;
      try {
        store = JSON.parse(rawNow);
      } catch (_) {}
      if (store && Array.isArray(store.clients)) {
        const print = fingerprint(store, presets);
        writeJSON(
          META_KEY,
          Object.assign(readMeta(), {
            fingerprint: print,
            lastChangeAt: marker.iniciadaEm,
            lastBackupAt: info.exportadoEm,
            lastBackupFile: info.arquivo,
            backupFingerprint: print,
          }),
        );
      }
      if (!writeJSON(IMPORT_KEY, null)) return { status: "pendente", ...info };
      return { status: "concluida", ...info };
    }
    if (now === marker.historicoAntes) {
      const presets = sanitizePresets(marker.presetsAntes);
      if (!samePresets(readPresets(), presets) && !writePresets(presets)) return { status: "pendente", ...info };
      crashPoint("recuperacao-presets");
      if (managedDrafts) {
        if (!writeLocalDrafts(marker.rascunhosAntes)) return { status: "pendente", ...info };
        crashPoint("recuperacao-rascunhos");
      }
      if (!writeJSON(IMPORT_KEY, null)) return { status: "pendente", ...info };
      return { status: "revertida", ...info };
    }
    return { status: "desconhecida", ...info };
  }
  // Aplica um backup já conferido, nesta ordem: marca, taxas, rascunhos, histórico, metadados, remove a marca.
  // Uma falha antes de trocar o histórico desfaz taxas e rascunhos; se desfazer também falhar, a marca fica
  // para a próxima abertura terminar. É síncrono, então nenhuma ação da tela entra no meio.
  function applyImport(options) {
    const replacingDamaged = damagedText !== null;
    if (replacingDamaged && !options.damagedCopyPath)
      return { ok: false, changed: false, error: "Salve antes a cópia do histórico danificado. Nada foi alterado." };
    if (!replacingDamaged && !writable)
      return { ok: false, changed: false, error: "A gravação está desativada nesta sessão. Nada foi alterado." };
    let current;
    try {
      current = root.localStorage.getItem(KEY);
    } catch (_) {
      return { ok: false, changed: false, error: "Não foi possível acessar o histórico local. Nada foi alterado." };
    }
    if (current !== (replacingDamaged ? damagedText : lastSaved))
      return {
        ok: false,
        changed: false,
        error:
          "O histórico mudou desde que o backup foi escolhido. Nada foi alterado; reabra o aplicativo e tente de novo.",
      };
    const managedDrafts = options.localDrafts !== undefined;
    if (managedDrafts && !validLocalDrafts(options.localDrafts))
      return {
        ok: false,
        changed: false,
        error: "Os rascunhos do backup estão em formato inválido. Nada foi alterado.",
      };
    let draftsBefore, draftsAfter;
    if (managedDrafts) {
      try {
        draftsBefore = readLocalDrafts();
      } catch (_) {
        return { ok: false, changed: false, error: "Não foi possível acessar os rascunhos locais. Nada foi alterado." };
      }
      draftsAfter = { ...draftsBefore, ...options.localDrafts };
    }
    const presetsBefore = readPresets();
    const presetsAfter = options.presets ? sanitizePresets(options.presets) : presetsBefore;
    const newRaw = JSON.stringify(options.store);
    const startedAt = new Date().toISOString();
    const marker = {
      versao: 1,
      iniciadaEm: startedAt,
      historicoAntes: hashText(current === null ? "" : current),
      historicoNovo: hashText(newRaw),
      presetsAntes: presetsBefore,
      presetsNovos: presetsAfter,
      ...(managedDrafts ? { rascunhosAntes: draftsBefore, rascunhosNovos: draftsAfter } : {}),
      origem: { arquivo: options.file || "", exportadoEm: options.exportedAt },
      copiaSeguranca: options.safetyPath || "",
      copiaDanificada: options.damagedCopyPath || "",
    };
    if (!writeJSON(IMPORT_KEY, marker))
      return {
        ok: false,
        changed: false,
        error: "Não foi possível iniciar a importação: o espaço pode estar cheio. Nada foi alterado.",
      };
    crashPoint("apos-marcador");
    if (!writePresets(presetsAfter)) {
      writeJSON(IMPORT_KEY, null);
      return {
        ok: false,
        changed: false,
        error: "Não foi possível gravar os presets do backup: o espaço pode estar cheio. Nada foi alterado.",
      };
    }
    crashPoint("apos-presets");
    function rollback(failure) {
      const draftsRestored = !managedDrafts || writeLocalDrafts(draftsBefore);
      const presetsRestored = writePresets(presetsBefore);
      if (!draftsRestored || !presetsRestored) {
        writable = false;
        warning = PENDING_WARNING;
        return {
          ok: false,
          changed: true,
          pending: true,
          error: `${failure} Seus clientes e precificações não foram alterados, mas os presets ou rascunhos anteriores ainda não puderam ser restaurados: o aplicativo vai restaurá-los ao reabrir. Até lá, a gravação fica pausada.`,
        };
      }
      writeJSON(IMPORT_KEY, null);
      return { ok: false, changed: false, error: `${failure} Nada foi alterado.` };
    }
    if (managedDrafts && !writeLocalDrafts(draftsAfter))
      return rollback("Não foi possível gravar os rascunhos do backup (o espaço pode estar cheio).");
    if (managedDrafts) crashPoint("apos-rascunhos");
    try {
      root.localStorage.setItem(KEY, newRaw);
    } catch (_) {
      return rollback("Não foi possível gravar o histórico do backup (o espaço pode estar cheio).");
    }
    crashPoint("apos-historico");
    lastSaved = newRaw;
    writable = true;
    damagedText = null;
    warning = "";
    contentPrint = fingerprint(options.store, presetsAfter);
    lastChange = startedAt;
    writeMeta({
      lastBackupAt: options.exportedAt,
      lastBackupFile: options.file || "",
      backupFingerprint: contentPrint,
    });
    crashPoint("apos-metadados");
    // Se a marca não sair, a próxima abertura vê o histórico já trocado e só faz a limpeza.
    writeJSON(IMPORT_KEY, null);
    return { ok: true, changed: true };
  }

  // ---- Histórico ----------------------------------------------------------------------------------
  // `create: false`: sem histórico, nada é gravado e `empty` fica verdadeiro até a primeira gravação.
  function load({ create = true } = {}) {
    let raw;
    try {
      raw = root.localStorage.getItem(KEY);
    } catch (_) {
      writable = false;
      warning =
        "Não foi possível acessar o histórico salvo neste computador. Nada será gravado nesta sessão; feche e abra o aplicativo novamente.";
      return root.Pricing.seedStore();
    }
    importRecovery = recoverImport(raw);
    const pending = Boolean(importRecovery && importRecovery.status === "pendente");
    if (pending) {
      writable = false;
      warning = PENDING_WARNING;
    }
    if (raw !== null) {
      let store = null;
      try {
        store = JSON.parse(raw);
      } catch (_) {}
      if (!validStore(store)) {
        // Histórico danificado: o original fica intacto e nada é gravado até existir uma cópia dele.
        writable = false;
        damagedText = raw;
        warning = DAMAGED_WARNING;
        return root.Pricing.seedStore();
      }
      lastSaved = raw;
      contentPrint = fingerprint(store);
      if (!pending && readMeta().fingerprint !== contentPrint) writeMeta({});
      return store;
    }
    if (pending) return root.Pricing.seedStore(); // nada é criado com uma importação pendente
    if (!create) {
      const client = { id: root.Pricing.uid(), name: "Meu cliente", live: [], marketplace: [] };
      return { version: 1, activeClientId: client.id, clients: [client] };
    }
    const store = root.Pricing.seedStore();
    lastSaved = JSON.stringify(store);
    try {
      root.localStorage.setItem(KEY, lastSaved);
    } catch (_) {
      writable = false;
      warning =
        "Não foi possível criar o histórico neste computador: o espaço pode estar cheio. Nada será gravado nesta sessão.";
      return store;
    }
    contentPrint = fingerprint(store);
    writeMeta({});
    return store;
  }
  function save(store) {
    if (!writable)
      throw new Error(
        "A gravação está desativada nesta sessão. Nada foi gravado; feche e abra o aplicativo novamente.",
      );
    let latest;
    try {
      latest = root.localStorage.getItem(KEY);
    } catch (_) {
      throw new Error(
        "Não foi possível acessar o histórico local. Nada foi gravado; feche e abra o aplicativo novamente.",
      );
    }
    if (latest !== lastSaved)
      throw new Error(
        "O histórico foi alterado em outra janela do aplicativo. Nada foi sobrescrito: feche esta janela e continue na outra, ou reabra o aplicativo.",
      );
    const serialized = JSON.stringify(store);
    try {
      root.localStorage.setItem(KEY, serialized);
      lastSaved = serialized;
    } catch (error) {
      throw new Error(
        "Não foi possível salvar: o espaço do histórico pode estar cheio. Remova fotos de itens antigos ou use fotos menores; o histórico anterior foi mantido.",
      );
    }
    // Trocar o cliente aberto não conta como alteração salva.
    if (noteContent(fingerprint(store))) writeMeta({});
  }

  // ---- Arquivos de backup -------------------------------------------------------------------------
  // "formato" é a primeira chave: o programa em Rust confere esse começo antes de gravar.
  function buildBackup(store, exportedAt, presets = readPresets()) {
    return JSON.stringify({
      formato: BACKUP_FORMAT,
      versao: BACKUP_VERSION,
      exportadoEm: exportedAt,
      dados: store,
      presets,
    });
  }
  function parseBackup(text) {
    const fail = error => ({ ok: false, error });
    if (typeof text !== "string" || !text.trim()) return fail("O arquivo está vazio. Nada foi alterado.");
    if (text.length > BACKUP_MAX_CHARS)
      return fail("O arquivo é grande demais para ser um backup do Precificador Rápido. Nada foi alterado.");
    let value;
    try {
      value = JSON.parse(text);
    } catch (_) {
      return fail("O arquivo não pôde ser lido como backup (pode estar incompleto). Nada foi alterado.");
    }
    if (!value || typeof value !== "object" || value.formato !== BACKUP_FORMAT)
      return fail("Este arquivo não é um backup do Precificador Rápido. Nada foi alterado.");
    if (!Number.isInteger(value.versao) || value.versao < 1)
      return fail("A versão deste backup é inválida. Nada foi alterado.");
    if (value.versao > BACKUP_VERSION)
      return fail(
        "Este backup foi criado por uma versão mais nova do aplicativo. Atualize o aplicativo antes de importar. Nada foi alterado.",
      );
    if (typeof value.exportadoEm !== "string" || !Number.isFinite(Date.parse(value.exportadoEm)))
      return fail("O backup não tem uma data de exportação válida. Nada foi alterado.");
    if (!validStore(value.dados) || !uniqueIds(value.dados))
      return fail("O backup está incompleto ou danificado. Nada foi alterado.");
    const problems = storeProblems(value.dados);
    if (problems.length) {
      const shown = problems.slice(0, 5).join("; ");
      return fail(
        `O backup não foi importado: ${problems.length === 1 ? "há 1 problema" : `há ${problems.length} problemas`}. ${shown}${problems.length > 5 ? `; e mais ${problems.length - 5}` : ""}. Nada foi alterado.`,
      );
    }
    // Backups antigos não têm "presets": nesse caso ficam as taxas atuais.
    // Taxas inválidas são informadas: a tela pergunta antes de importar sem elas.
    const presets = "presets" in value ? checkPresets(value.presets) : null;
    return {
      ok: true,
      store: value.dados,
      exportedAt: value.exportadoEm,
      presets: presets ? presets.clean : null,
      presetProblems: presets ? presets.problems : [],
    };
  }
  // `presets` são as que foram para o arquivo: se mudaram nesse meio-tempo, o backup não está em dia.
  function markBackup(store, at, file, presets = readPresets()) {
    return writeMeta({ lastBackupAt: at, lastBackupFile: file || "", backupFingerprint: fingerprint(store, presets) });
  }

  // ---- Rascunhos ----------------------------------------------------------------------------------
  function readDrafts() {
    const value = readJSON(DRAFTS_KEY);
    return value &&
      value.versao === 1 &&
      value.entries &&
      typeof value.entries === "object" &&
      !Array.isArray(value.entries)
      ? value
      : null;
  }
  // Com o histórico ilegível nada é gravado: os rascunhos ficam como estavam.
  function writeDrafts(value) {
    return writable ? writeJSON(DRAFTS_KEY, value) : false;
  }
  root.PricingStorage = {
    load,
    save,
    key: KEY,
    get warning() {
      return warning;
    },
    get writable() {
      return writable;
    },
    get empty() {
      return writable && lastSaved === null;
    },
    get damaged() {
      return damagedText !== null;
    },
    get damagedText() {
      return damagedText;
    },
    get contentFingerprint() {
      return contentPrint;
    },
    get lastChange() {
      return lastChange;
    },
    get metaFailed() {
      return metaFailed;
    },
    get importRecovery() {
      return importRecovery;
    },
    fingerprint,
    buildBackup,
    parseBackup,
    markBackup,
    readMeta,
    readDrafts,
    writeDrafts,
    readPresets,
    savePresets,
    effectivePresets,
    checkClientRates,
    applyImport,
    _setFailpoint(name) {
      failpoint = name;
    }, // só nos testes
  };
  if (typeof module === "object" && module.exports) module.exports = root.PricingStorage;
})(globalThis);
