"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");

const data = new Map(),
  writes = new Map();
let failRule = () => false;
globalThis.localStorage = {
  getItem: key => data.get(key) ?? null,
  setItem(key, value) {
    writes.set(key, (writes.get(key) || 0) + 1);
    if (failRule(key, writes.get(key))) throw new Error("QuotaExceededError");
    data.set(key, String(value));
  },
  removeItem(key) {
    writes.set(key, (writes.get(key) || 0) + 1);
    if (failRule(key, writes.get(key))) throw new Error("QuotaExceededError");
    data.delete(key);
  },
};
require(path.join(__dirname, "../src/js/domain.js"));
const storagePath = path.join(__dirname, "../src/js/storage.js");
const K = {
  history: "precificador-rapido.v1",
  meta: "precificador-rapido.meta.v1",
  presets: "precificador-rapido.presets.v1",
  marker: "precificador-rapido.importacao.v1",
  sheet: "precificador-rapido.planilha-live.v1",
  forms: "precificador-rapido.rascunhos.v1",
  stages: "precificador-rapido.simulacoes.v1",
};
const draftKeys = [K.sheet, K.forms, K.stages];
const preset = commission => ({
  shopee: { commission, fixed: "4", tax: "6", affiliate: "0", revisadoEm: "2026-11-25T12:00:00.000Z" },
});
function reopen() {
  delete require.cache[require.resolve(storagePath)];
  return require(storagePath);
}
function setup() {
  data.clear();
  writes.clear();
  failRule = () => false;
  const S = reopen(),
    original = S.load();
  data.set(K.presets, JSON.stringify({ versao: 1, presets: preset("15") }));
  data.set(K.sheet, '{"version":1,"clients":[["old",[]]]}');
  data.set(K.forms, '{"versao":1,"entries":{"old":{}}}');
  // A chave ausente também entra no que é desfeito, de propósito.
  const localDrafts = {
    [K.sheet]: '{"version":1,"clients":[["new",[]]]}',
    [K.forms]: null,
    [K.stages]: '{"version":1,"scopes":[]}',
  };
  const imported = JSON.parse(JSON.stringify(original));
  imported.clients[0].name = "Cliente importado com rascunhos";
  return {
    S,
    original,
    options: {
      store: imported,
      presets: preset("20"),
      localDrafts,
      exportedAt: "2026-11-25T12:00:00.000Z",
      file: "backup.json",
      safetyPath: "seguranca.json",
    },
  };
}
const snapshot = () => Object.fromEntries(data);
const currentDrafts = () => Object.fromEntries(draftKeys.map(key => [key, data.get(key) ?? null]));
function failNext(key) {
  const next = (writes.get(key) || 0) + 1;
  failRule = (writeKey, count) => writeKey === key && count === next;
}

test("a importação aplica os rascunhos junto com o histórico", () => {
  const { S, options } = setup();
  assert.equal(S.applyImport(options).ok, true);
  assert.deepEqual(currentDrafts(), options.localDrafts);
  assert.equal(JSON.parse(data.get(K.history)).clients[0].name, options.store.clients[0].name);
  assert.deepEqual(S.readPresets(), options.presets);
  assert.equal(data.has(K.marker), false);
  const next = reopen();
  next.load();
  assert.deepEqual(currentDrafts(), options.localDrafts, "abrir de novo não descarta os rascunhos importados");
});

test("rascunho não informado mantém o valor que tinha", () => {
  const { S, options } = setup(),
    before = currentDrafts();
  options.localDrafts = { [K.sheet]: "new serialized worksheet draft" };
  assert.equal(S.applyImport(options).ok, true);
  assert.deepEqual(currentDrafts(), { ...before, ...options.localDrafts });
});

test("chave desconhecida ou valor que não é texto é recusado sem gravar", () => {
  for (const localDrafts of [null, [], { other: "x" }, { [K.sheet]: {} }, { [K.sheet]: 3 }]) {
    const { S, options } = setup(),
      before = snapshot();
    assert.equal(S.applyImport({ ...options, localDrafts }).ok, false);
    assert.deepEqual(snapshot(), before);
  }
});

test("interrupção em cada etapa recupera os rascunhos certos", () => {
  const steps = {
    "apos-marcador": "revertida",
    "apos-presets": "revertida",
    "apos-rascunhos": "revertida",
    "apos-historico": "concluida",
    "apos-metadados": "concluida",
  };
  for (const [step, status] of Object.entries(steps)) {
    const { S, options } = setup(),
      before = snapshot(),
      draftsBefore = currentDrafts();
    S._setFailpoint(step);
    assert.throws(() => S.applyImport(options), /Falha simulada/, step);
    const marker = JSON.parse(data.get(K.marker));
    assert.deepEqual(marker.rascunhosAntes, draftsBefore, step + ": captures actual local values");
    assert.deepEqual(marker.rascunhosNovos, options.localDrafts, step);
    assert.match(marker.historicoAntes, /^[a-f0-9]+:\d+$/, step + ": only a history hash is stored");
    assert.match(marker.historicoNovo, /^[a-f0-9]+:\d+$/, step + ": no second full history");
    const next = reopen();
    next.load();
    assert.equal(next.importRecovery.status, status, step);
    assert.equal(data.has(K.marker), false, step);
    if (status === "revertida") {
      assert.equal(data.get(K.history), before[K.history], step);
      assert.deepEqual(next.readPresets(), preset("15"), step);
      assert.deepEqual(currentDrafts(), draftsBefore, step);
    } else {
      assert.equal(JSON.parse(data.get(K.history)).clients[0].name, options.store.clients[0].name, step);
      assert.deepEqual(next.readPresets(), options.presets, step);
      assert.deepEqual(currentDrafts(), options.localDrafts, step);
    }
  }
});

test("falha ao gravar rascunho ou histórico devolve todas as chaves", () => {
  for (const key of [...draftKeys, K.history]) {
    const { S, options } = setup(),
      before = snapshot();
    failNext(key);
    const result = S.applyImport(options);
    assert.equal(result.ok, false, key);
    assert.equal(result.changed, false, key);
    assert.deepEqual(snapshot(), before, key + ": rollback includes earlier draft writes and presets");
  }
});

test("se desfazer os rascunhos falhar, a gravação pausa e termina na próxima abertura", () => {
  const { S, options } = setup(),
    before = snapshot(),
    draftsBefore = currentDrafts();
  const sheetRollback = (writes.get(K.sheet) || 0) + 2;
  const historyWrite = (writes.get(K.history) || 0) + 1;
  failRule = (key, count) =>
    (key === K.sheet && count === sheetRollback) || (key === K.history && count === historyWrite);
  const result = S.applyImport(options);
  assert.equal(result.ok, false);
  assert.equal(result.pending, true);
  assert.equal(S.writable, false);
  assert.equal(data.get(K.history), before[K.history]);
  assert.equal(data.get(K.meta), before[K.meta]);
  assert.ok(data.has(K.marker));
  assert.throws(() => S.save(options.store), /desativada/);
  failRule = () => false;
  const next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "revertida");
  assert.deepEqual(currentDrafts(), draftsBefore);
  assert.deepEqual(next.readPresets(), preset("15"));
  assert.equal(data.has(K.marker), false);
});

test("recuperação de rascunho que falha continua pendente até conseguir", () => {
  const { S, options } = setup();
  S._setFailpoint("apos-historico");
  assert.throws(() => S.applyImport(options), /Falha simulada/);
  // A missing imported draft has to be repaired before the recovery can commit.
  data.set(K.sheet, "interrupted draft");
  failNext(K.sheet);
  let next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "pendente");
  assert.equal(next.writable, false);
  assert.ok(data.has(K.marker));
  failRule = () => false;
  next = reopen();
  next.load();
  assert.equal(next.importRecovery.status, "concluida");
  assert.deepEqual(currentDrafts(), options.localDrafts);
  assert.equal(data.has(K.marker), false);
});
