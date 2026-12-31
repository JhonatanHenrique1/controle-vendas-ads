const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");

// In-memory localStorage that can fail a given write (to simulate a full disk at any step).
const data = new Map();
let failRule = () => false;
const writes = {};
globalThis.localStorage = {
  getItem: key => (data.has(key) ? data.get(key) : null),
  setItem: (key, value) => {
    writes[key] = (writes[key] || 0) + 1;
    if (failRule(key, writes[key])) throw new Error("QuotaExceededError");
    data.set(key, String(value));
  },
  removeItem: key => {
    writes[key] = (writes[key] || 0) + 1;
    if (failRule(key, writes[key])) throw new Error("QuotaExceededError");
    data.delete(key);
  },
};
const P = require(path.join(__dirname, "../src/js/domain.js"));
const storagePath = path.join(__dirname, "../src/js/storage.js");
const KEYS = {
  history: "precificador-rapido.v1",
  meta: "precificador-rapido.meta.v1",
  presets: "precificador-rapido.presets.v1",
  drafts: "precificador-rapido.rascunhos.v1",
  marker: "precificador-rapido.importacao.v1",
};

// "Abrir o app": uma cópia nova do módulo lendo os mesmos dados.
function reopen() {
  delete require.cache[require.resolve(storagePath)];
  return require(storagePath);
}
function reset() {
  data.clear();
  failRule = () => false;
  for (const key of Object.keys(writes)) delete writes[key];
}
const failOn = (key, nth = 1) => {
  const start = writes[key] || 0;
  failRule = (k, count) => k === key && count === start + nth;
};
const snapshot = () => Object.fromEntries([...data.entries()]);
const backupOf = (S, store, presets) => S.buildBackup(store, "2026-10-28T12:00:00.000Z", presets);
const ownPreset = {
  shopee: { commission: "15", fixed: "4,00", tax: "6", affiliate: "0", revisadoEm: "2026-10-20T10:00:00.000Z" },
};
// Abre o app com os dados de exemplo e devolve um backup válido e diferente.
function prepare() {
  reset();
  const S = reopen();
  const store = S.load();
  const other = JSON.parse(JSON.stringify(store));
  other.clients[0].name = "Cliente do backup";
  const parsed = S.parseBackup(backupOf(S, other, ownPreset));
  assert.equal(parsed.ok, true);
  return { S, store, parsed };
}
const importOptions = parsed => ({
  store: parsed.store,
  presets: parsed.presets,
  exportedAt: parsed.exportedAt,
  file: "b.json",
  safetyPath: "C:/seguranca.json",
});

test("a importação aceita o que o app salva, inclusive formatos antigos", () => {
  const { S, store } = prepare();
  const legacy = JSON.parse(JSON.stringify(store));
  legacy.clients[0].live[0].draft.channel = "TikTok Shop";
  delete legacy.clients[0].live[1].draft.image;
  delete legacy.clients[0].live[1].draft.preset;
  for (const field of ["affiliate", "coupon", "couponType", "couponFunded"])
    delete legacy.clients[0].marketplace[0].draft[field];
  delete legacy.clients[1].live[0].draft.shipping;
  legacy.clients[1].live[0].draft.campoFuturo = "mantido";
  const parsed = S.parseBackup(backupOf(S, legacy, {}));
  assert.equal(parsed.ok, true, parsed.error);
  assert.equal(parsed.store.clients[1].live[0].draft.campoFuturo, "mantido");
  assert.deepEqual(parsed.presetProblems, []);
});

test("backup TikTok Shop preserva afiliado e aceita o formato antigo sem esse campo", () => {
  const { S, store } = prepare();
  const draft = store.clients[0].marketplace[0].draft;
  draft.channel = "TikTok Shop";
  draft.preset = "tiktok-shop";
  draft.affiliate = "7,5";
  let parsed = S.parseBackup(backupOf(S, store, {}));
  assert.equal(parsed.ok, true, parsed.error);
  assert.equal(parsed.store.clients[0].marketplace[0].draft.affiliate, "7,5");
  for (const invalid of [7.5, null, true, "101", "-1", "inválido"]) {
    draft.affiliate = invalid;
    parsed = S.parseBackup(backupOf(S, store, {}));
    assert.equal(parsed.ok, false, String(invalid));
    assert.match(parsed.error, /afiliado/);
  }
  delete draft.affiliate;
  parsed = S.parseBackup(backupOf(S, store, {}));
  assert.equal(parsed.ok, true, parsed.error);
  assert.equal("affiliate" in draft, false, "validar não altera o backup original");
});

test("campo ausente ou de tipo errado é recusado com cliente, item e campo", () => {
  const { S, store } = prepare();
  const cases = [
    [
      d => {
        delete d.commission;
      },
      /falta a comissão/,
    ],
    [
      d => {
        delete d.tax;
      },
      /falta o imposto/,
    ],
    [
      d => {
        d.couponFunded = "false";
      },
      /verdadeiro ou falso/,
    ],
    [
      d => {
        d.couponType = "desconto";
      },
      /tipo de cupom inválido/,
    ],
    [
      d => {
        d.cost = "0";
      },
      /custo maior que zero/,
    ],
    [
      d => {
        d.ads = 12;
      },
      /custo de Ads não está em formato de texto/,
    ],
    [
      d => {
        d.image = "javascript:alert(1)";
      },
      /foto está em um formato não reconhecido/,
    ],
    [
      d => {
        d.name = "   ";
      },
      /nome do produto está vazio/,
    ],
  ];
  for (const [change, reason] of cases) {
    const copy = JSON.parse(JSON.stringify(store));
    change(copy.clients[0].live[0].draft);
    const parsed = S.parseBackup(backupOf(S, copy, {}));
    assert.equal(parsed.ok, false, String(reason));
    assert.match(parsed.error, reason);
    assert.match(parsed.error, /Cliente “Calçados Aurora”, Live/);
    assert.match(parsed.error, /Nada foi alterado/);
  }
});

test("taxas inválidas no backup são informadas", () => {
  const { S, store } = prepare();
  const parsed = S.parseBackup(
    backupOf(S, store, {
      ...ownPreset,
      "tiktok-live": {
        commission: "999",
        fixed: "4",
        tax: "8",
        affiliate: "6",
        revisadoEm: "2026-10-20T10:00:00.000Z",
      },
      inventado: { commission: "1", fixed: "1", tax: "1", affiliate: "1", revisadoEm: "2026-10-20T10:00:00.000Z" },
    }),
  );
  assert.equal(parsed.ok, true);
  assert.deepEqual(Object.keys(parsed.presets), ["shopee"]);
  assert.equal(parsed.presetProblems.length, 2);
  assert.match(parsed.presetProblems.join(" "), /TikTok Live: a comissão fora do limite/);
  assert.match(parsed.presetProblems.join(" "), /“inventado” não existe/);
});

test("a importação troca histórico e taxas e mantém certa a situação do backup", () => {
  const { S, parsed } = prepare();
  const result = S.applyImport(importOptions(parsed));
  assert.equal(result.ok, true);
  assert.equal(JSON.parse(data.get(KEYS.history)).clients[0].name, "Cliente do backup");
  assert.deepEqual(S.readPresets(), ownPreset);
  const meta = S.readMeta();
  assert.equal(meta.backupFingerprint, S.contentFingerprint);
  assert.equal(meta.fingerprint, S.contentFingerprint);
  assert.equal(meta.lastBackupAt, "2026-10-28T12:00:00.000Z");
  assert.equal(data.has(KEYS.marker), false);
  const again = reopen();
  again.load();
  assert.equal(again.contentFingerprint, again.readMeta().backupFingerprint, 'still "em dia" after reopening');
});

test("backup sem taxas mantém as atuais", () => {
  const { S, store } = prepare();
  data.set(KEYS.presets, JSON.stringify({ versao: 1, presets: ownPreset }));
  const legacy = JSON.parse(backupOf(S, store, {}));
  delete legacy.presets;
  const parsed = S.parseBackup(JSON.stringify(legacy));
  assert.equal(parsed.presets, null);
  assert.equal(S.applyImport(importOptions(parsed)).ok, true);
  assert.deepEqual(S.readPresets(), ownPreset);
});

test("a importação é recusada se o histórico mudou depois da escolha do arquivo", () => {
  const { S, parsed } = prepare();
  const changed = JSON.parse(data.get(KEYS.history));
  changed.clients[0].name = "Mudou em outra janela";
  data.set(KEYS.history, JSON.stringify(changed));
  const before = snapshot();
  const result = S.applyImport(importOptions(parsed));
  assert.equal(result.ok, false);
  assert.match(result.error, /Nada foi alterado/);
  assert.deepEqual(snapshot(), before);
});

test("falha ao gravar a marca, as taxas ou o histórico deixa tudo como estava", () => {
  for (const key of [KEYS.marker, KEYS.presets, KEYS.history]) {
    const { S, parsed } = prepare();
    data.set(KEYS.presets, JSON.stringify({ versao: 1, presets: { shein: { ...ownPreset.shopee } } }));
    const before = snapshot();
    failOn(key);
    const result = S.applyImport(importOptions(parsed));
    assert.equal(result.ok, false, key);
    assert.equal(result.changed, false, key);
    assert.match(result.error, /Nada foi alterado/, key);
    assert.deepEqual(snapshot(), before, `${key}: history, presets, metadata and marker unchanged`);
  }
});

test("se desfazer as taxas também falhar, a próxima abertura termina", () => {
  const { S, parsed } = prepare();
  const presetsBefore = { shein: { ...ownPreset.shopee } };
  data.set(KEYS.presets, JSON.stringify({ versao: 1, presets: presetsBefore }));
  const historyBefore = data.get(KEYS.history);
  const metaBefore = data.get(KEYS.meta);
  const start = { history: writes[KEYS.history] || 0, presets: writes[KEYS.presets] || 0 };
  failRule = (key, count) =>
    (key === KEYS.history && count === start.history + 1) || (key === KEYS.presets && count === start.presets + 2);
  const result = S.applyImport(importOptions(parsed));
  assert.equal(result.ok, false);
  assert.equal(result.pending, true);
  assert.equal(data.get(KEYS.history), historyBefore, "histórico intacto");
  assert.equal(data.get(KEYS.meta), metaBefore, "situação do backup intacta");
  assert.ok(data.has(KEYS.marker), "marca mantida para a próxima abertura");
  failRule = () => false;
  const next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "revertida");
  assert.deepEqual(next.readPresets(), presetsBefore);
  assert.equal(data.has(KEYS.marker), false);
});

test("uma interrupção em qualquer etapa é concluída ou desfeita na próxima abertura", () => {
  const expected = {
    "apos-marcador": "revertida",
    "apos-presets": "revertida",
    "apos-historico": "concluida",
    "apos-metadados": "concluida",
  };
  for (const [step, status] of Object.entries(expected)) {
    const { S, parsed } = prepare();
    const presetsBefore = { shein: { ...ownPreset.shopee } };
    data.set(KEYS.presets, JSON.stringify({ versao: 1, presets: presetsBefore }));
    const historyBefore = data.get(KEYS.history);
    S._setFailpoint(step);
    assert.throws(() => S.applyImport(importOptions(parsed)), /Falha simulada/, step);
    const next = reopen();
    next.load();
    assert.equal(next.importRecovery.status, status, step);
    assert.equal(next.importRecovery.copiaSeguranca, "C:/seguranca.json", step);
    assert.equal(data.has(KEYS.marker), false, step);
    if (status === "revertida") {
      assert.equal(data.get(KEYS.history), historyBefore, step);
      assert.deepEqual(next.readPresets(), presetsBefore, step);
    } else {
      assert.equal(JSON.parse(data.get(KEYS.history)).clients[0].name, "Cliente do backup", step);
      assert.deepEqual(next.readPresets(), ownPreset, step);
      assert.equal(next.readMeta().backupFingerprint, next.contentFingerprint, step);
      assert.equal(next.readMeta().lastBackupAt, "2026-10-28T12:00:00.000Z", step);
    }
  }
});

test("falha durante a recuperação mantém a marca até outra abertura concluir", () => {
  const { S, parsed } = prepare();
  const presetsBefore = { shein: { ...ownPreset.shopee } };
  data.set(KEYS.presets, JSON.stringify({ versao: 1, presets: presetsBefore }));
  S._setFailpoint("apos-presets");
  assert.throws(() => S.applyImport(importOptions(parsed)), /Falha simulada/);
  // 1ª abertura: sem espaço, as taxas ainda não voltam.
  failOn(KEYS.presets);
  let next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "pendente");
  assert.ok(data.has(KEYS.marker));
  // 2ª abertura: o programa fecha no meio da recuperação.
  failRule = () => false;
  next = reopen();
  next._setFailpoint("recuperacao-presets");
  assert.throws(() => next.load(), /Falha simulada/);
  assert.ok(data.has(KEYS.marker));
  // 3ª abertura: tudo volta ao que era antes da importação.
  next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "revertida");
  assert.deepEqual(next.readPresets(), presetsBefore);
  assert.equal(data.has(KEYS.marker), false);
});

test("histórico danificado: nada é gravado, os rascunhos ficam e substituir exige a cópia antes", () => {
  reset();
  data.set(KEYS.history, "{histórico quebrado");
  data.set(
    KEYS.drafts,
    '{"versao":1,"savedAt":"x","entries":{"a:live:tiktok-live":{"draft":{"name":"meu rascunho"}}}}',
  );
  const S = reopen();
  const shown = S.load();
  assert.equal(S.damaged, true);
  assert.equal(S.writable, false);
  assert.equal(S.damagedText, "{histórico quebrado");
  assert.equal(shown.clients[0].name, "Calçados Aurora", "os dados de exemplo só aparecem, não são salvos");
  assert.equal(S.writeDrafts(null), false);
  assert.match(data.get(KEYS.drafts), /meu rascunho/, "rascunhos intactos");
  assert.throws(() => S.save(shown));
  const helper = reopen(); // a separate module only to build a valid backup
  const parsed = helper.parseBackup(helper.buildBackup(P.seedStore(), "2026-10-28T12:00:00.000Z", {}));
  const refused = S.applyImport({ ...importOptions(parsed) });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /cópia do histórico danificado/);
  assert.equal(data.get(KEYS.history), "{histórico quebrado");
  const done = S.applyImport({ ...importOptions(parsed), damagedCopyPath: "C:/historico-danificado.txt" });
  assert.equal(done.ok, true);
  assert.equal(S.damaged, false);
  assert.equal(S.writable, true);
  const next = reopen();
  next.load();
  assert.equal(next.damaged, false);
});

test("substituição interrompida de um histórico danificado termina na próxima abertura", () => {
  reset();
  data.set(KEYS.history, "lixo");
  const S = reopen();
  S.load();
  const parsed = S.parseBackup(S.buildBackup(P.seedStore(), "2026-10-28T12:00:00.000Z", {}));
  S._setFailpoint("apos-historico");
  assert.throws(() => S.applyImport({ ...importOptions(parsed), damagedCopyPath: "C:/copia.txt" }), /Falha simulada/);
  const next = reopen();
  next.load();
  assert.equal(next.damaged, false);
  assert.equal(next.importRecovery.status, "concluida");
  assert.equal(next.importRecovery.copiaDanificada, "C:/copia.txt");
});

test("o backup não continua em dia se os metadados não foram gravados", () => {
  reset();
  const S = reopen();
  const store = S.load();
  S.markBackup(store, "2026-10-28T12:00:00.000Z", "x.json");
  assert.equal(S.readMeta().backupFingerprint, S.contentFingerprint);
  failRule = key => key === KEYS.meta;
  const changed = JSON.parse(JSON.stringify(store));
  changed.clients[0].name = "Outro nome";
  S.save(changed);
  assert.equal(S.metaFailed, true);
  assert.notEqual(S.contentFingerprint, S.readMeta().backupFingerprint, "a tela compara com o que está salvo");
  failRule = () => false;
  const again = JSON.parse(JSON.stringify(changed));
  again.clients[0].name = "Mais um nome";
  S.save(again);
  assert.equal(S.metaFailed, false);
  assert.equal(S.readMeta().fingerprint, S.contentFingerprint);
});

// ---- Falhas em sequência ------------------------------------------------------------------------

const draftsWith = (store, price) => {
  const item = store.clients[0].live[0];
  return {
    versao: 1,
    savedAt: "2026-10-28T11:00:00.000Z",
    entries: {
      [`${store.clients[0].id}:live:tiktok-live`]: { draft: { ...item.draft, price }, editingId: item.id, image: null },
    },
  };
};

test("se as taxas não puderam ser desfeitas, nada mais é salvo até reabrir", () => {
  const { S, store, parsed } = prepare();
  const mine = { shopee: { ...ownPreset.shopee, commission: "7" } };
  S.savePresets(mine, store);
  S.writeDrafts(draftsWith(store, "50,00"));
  const historyBefore = data.get(KEYS.history),
    draftsBefore = data.get(KEYS.drafts);
  const start = { history: writes[KEYS.history] || 0, presets: writes[KEYS.presets] || 0 };
  failRule = (key, count) =>
    (key === KEYS.history && count === start.history + 1) || (key === KEYS.presets && count === start.presets + 2);
  const result = S.applyImport(importOptions(parsed));
  assert.equal(result.pending, true);
  failRule = () => false; // mesmo com espaço de novo, a sessão não grava por cima do que falta desfazer
  assert.equal(S.writable, false);
  assert.match(S.warning, /reabra o aplicativo/i);
  assert.throws(() => S.savePresets({ shopee: { ...ownPreset.shopee, commission: "11" } }, store), /desativada/);
  const changed = JSON.parse(JSON.stringify(store));
  changed.clients[0].name = "Mudança depois da falha";
  assert.throws(() => S.save(changed), /desativada/);
  assert.equal(S.writeDrafts(draftsWith(store, "70,00")), false);
  assert.equal(data.get(KEYS.history), historyBefore);
  assert.equal(data.get(KEYS.drafts), draftsBefore);
  const next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "revertida");
  assert.deepEqual(next.readPresets(), mine, "as taxas próprias voltaram");
  assert.equal(next.writable, true);
  assert.match(data.get(KEYS.drafts), /50,00/, "os rascunhos de antes da falha continuam");
});

test("sem resolver a importação interrompida, a sessão não salva nada", () => {
  const { S, parsed } = prepare();
  S._setFailpoint("apos-historico");
  assert.throws(() => S.applyImport(importOptions(parsed)), /Falha simulada/);
  failRule = key => key === KEYS.marker; // a marca não sai nesta abertura
  const next = reopen();
  const shown = next.load();
  assert.equal(next.importRecovery.status, "pendente");
  assert.equal(next.writable, false);
  assert.match(next.warning, /reabra o aplicativo/i);
  assert.throws(() => next.savePresets({ shopee: { ...ownPreset.shopee, commission: "11" } }, shown), /desativada/);
  assert.throws(() => next.save(shown), /desativada/);
  failRule = () => false;
  const later = reopen();
  later.load();
  assert.equal(later.importRecovery.status, "concluida");
  assert.equal(later.writable, true);
  assert.deepEqual(later.readPresets(), ownPreset);
});

test("importação concluída na abertura descarta os rascunhos anteriores, como a normal", () => {
  for (const step of ["apos-historico", "apos-metadados"]) {
    const { S, store, parsed } = prepare();
    S.writeDrafts(draftsWith(store, "999,00"));
    S._setFailpoint(step);
    assert.throws(() => S.applyImport(importOptions(parsed)), /Falha simulada/, step);
    const next = reopen();
    next.load();
    assert.equal(next.importRecovery.status, "concluida", step);
    assert.equal(next.importRecovery.rascunhosDescartados, true, step);
    assert.equal(next.readDrafts(), null, step);
    assert.equal(data.has(KEYS.marker), false, step);
  }
  // Importação desfeita mantém os rascunhos: os dados deles voltaram.
  const { S, store, parsed } = prepare();
  S.writeDrafts(draftsWith(store, "999,00"));
  S._setFailpoint("apos-presets");
  assert.throws(() => S.applyImport(importOptions(parsed)), /Falha simulada/);
  const next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "revertida");
  assert.match(data.get(KEYS.drafts), /999,00/);
});

test("se os rascunhos antigos não saem, a importação fica pendente e nada é salvo", () => {
  const { S, store, parsed } = prepare();
  S.writeDrafts(draftsWith(store, "999,00"));
  S._setFailpoint("apos-historico");
  assert.throws(() => S.applyImport(importOptions(parsed)), /Falha simulada/);
  failRule = key => key === KEYS.drafts;
  const next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "pendente");
  assert.equal(next.writable, false);
  assert.ok(data.has(KEYS.marker));
  failRule = () => false;
  const later = reopen();
  later.load();
  assert.equal(later.importRecovery.status, "concluida");
  assert.equal(later.readDrafts(), null);
});

test("restauração interrompida de um histórico danificado mantém os rascunhos", () => {
  reset();
  data.set(KEYS.history, "lixo");
  data.set(
    KEYS.drafts,
    JSON.stringify({ versao: 1, savedAt: "x", entries: { "a:live:tiktok-live": { draft: { name: "meu rascunho" } } } }),
  );
  const S = reopen();
  S.load();
  const parsed = S.parseBackup(S.buildBackup(P.seedStore(), "2026-10-28T12:00:00.000Z", {}));
  S._setFailpoint("apos-historico");
  assert.throws(() => S.applyImport({ ...importOptions(parsed), damagedCopyPath: "C:/copia.txt" }), /Falha simulada/);
  const next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "concluida");
  assert.notEqual(next.importRecovery.rascunhosDescartados, true);
  assert.match(data.get(KEYS.drafts), /meu rascunho/);
});

test("a situação do backup compara com as taxas que foram para o arquivo", () => {
  reset();
  const S = reopen();
  const store = S.load();
  S.savePresets({ shopee: { ...ownPreset.shopee, commission: "7" } }, store);
  const inFile = S.readPresets();
  const content = S.buildBackup(store, "2026-10-28T12:00:00.000Z", inFile);
  S.savePresets({ shopee: { ...ownPreset.shopee, commission: "9" } }, store); // mudou enquanto o arquivo era gravado
  S.markBackup(store, "2026-10-28T12:00:00.000Z", "b.json", inFile);
  assert.equal(JSON.parse(content).presets.shopee.commission, "7");
  assert.notEqual(S.readMeta().backupFingerprint, S.contentFingerprint, "o arquivo é mais antigo que as taxas atuais");
  S.markBackup(store, "2026-10-28T12:05:00.000Z", "c.json", S.readPresets());
  assert.equal(S.readMeta().backupFingerprint, S.contentFingerprint);
});
