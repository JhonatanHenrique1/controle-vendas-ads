const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");

// localStorage em memória, com limite de tamanho opcional.
function memoryStorage(limit = Infinity) {
  const data = new Map();
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      const size = [...data].reduce((sum, [k, v]) => sum + (k === key ? 0 : v.length), 0) + String(value).length;
      if (size > limit) throw new Error("QuotaExceededError");
      data.set(key, String(value));
    },
    removeItem: key => data.delete(key),
  };
}
Object.defineProperty(globalThis, "localStorage", { value: memoryStorage(), configurable: true, writable: true });
const P = require(path.join(__dirname, "../src/js/domain.js"));
const S = require(path.join(__dirname, "../src/js/storage.js"));

const sample = () => P.seedStore();
const backupOf = (store, at = "2026-10-28T17:32:00.000Z") => S.buildBackup(store, at);

test("exportar e ler o backup devolve o histórico igual", () => {
  const store = sample();
  const text = backupOf(store);
  assert.ok(text.startsWith('{"formato":"precificador-rapido-backup"'), "o programa em Rust confere esse começo");
  const parsed = S.parseBackup(text);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.store, store);
  assert.equal(parsed.exportedAt, "2026-10-28T17:32:00.000Z");
});

test("arquivo de outro programa, danificado, cortado ou mais novo é recusado com o motivo", () => {
  const store = sample();
  const good = JSON.parse(backupOf(store));
  const cases = [
    ["", /vazio/],
    [backupOf(store).slice(0, -20), /não pôde ser lido/],
    ['{"a":1}', /não é um backup/],
    [JSON.stringify({ ...good, formato: "outro" }), /não é um backup/],
    [JSON.stringify({ ...good, versao: 2 }), /versão mais nova/],
    [JSON.stringify({ ...good, versao: "1" }), /versão/],
    [JSON.stringify({ ...good, exportadoEm: "ontem" }), /data de exportação/],
    [JSON.stringify({ ...good, dados: { ...store, clients: [] } }), /danificado/],
    [JSON.stringify({ ...good, dados: { ...store, activeClientId: "nenhum" } }), /danificado/],
  ];
  for (const [text, reason] of cases) {
    const parsed = S.parseBackup(text);
    assert.equal(parsed.ok, false, text.slice(0, 60));
    assert.match(parsed.error, reason);
    assert.match(parsed.error, /Nada foi alterado/);
  }
});

test("backup com identificadores repetidos é recusado", () => {
  const store = sample();
  store.clients[1].live[0].id = store.clients[0].live[0].id;
  assert.equal(S.parseBackup(backupOf(store)).ok, false);
  const twins = sample();
  twins.clients[1].id = twins.clients[0].id;
  assert.equal(S.parseBackup(backupOf(twins)).ok, false);
});

test("a impressão digital segue o conteúdo salvo, não o cliente aberto", () => {
  const store = sample();
  const before = S.fingerprint(store);
  assert.equal(S.fingerprint({ ...store, activeClientId: store.clients[1].id }), before);
  store.clients[0].live[0].draft.price = "121,00";
  assert.notEqual(S.fingerprint(store), before);
});

test("salvar registra a hora da mudança, e o backup marca os dados como em dia", () => {
  localStorage.data.clear();
  const store = S.load();
  const meta = S.readMeta();
  assert.ok(meta.fingerprint);
  assert.equal(meta.lastChangeAt, undefined, "os dados de exemplo não contam como alteração");
  S.save({ ...store, activeClientId: store.clients[1].id });
  assert.equal(S.readMeta().lastChangeAt, undefined, "trocar de cliente não é alteração");
  const changed = { ...store, clients: store.clients.map((c, i) => (i ? c : { ...c, name: "Outro nome" })) };
  S.save(changed);
  assert.ok(S.readMeta().lastChangeAt);
  S.markBackup(changed, "2026-10-28T18:00:00.000Z", "C:/x.json");
  assert.equal(S.readMeta().backupFingerprint, S.readMeta().fingerprint);
  assert.equal(S.readMeta().lastBackupAt, "2026-10-28T18:00:00.000Z");
});

test("taxas próprias só valem para canais conhecidos, com valores válidos e data de revisão", () => {
  localStorage.data.clear();
  const store = S.load();
  const saved = S.savePresets(
    {
      "tiktok-live": {
        commission: "7,5",
        fixed: "4,00",
        tax: "8",
        affiliate: "6",
        revisadoEm: "2026-10-28T10:00:00.000Z",
      },
      "live-custom": { commission: "1", fixed: "1", tax: "1", affiliate: "1", revisadoEm: "2026-10-28T10:00:00.000Z" },
      inventado: { commission: "1", fixed: "1", tax: "1", affiliate: "1", revisadoEm: "2026-10-28T10:00:00.000Z" },
      "shopee-live": {
        commission: "140",
        fixed: "4",
        tax: "6",
        affiliate: "5",
        revisadoEm: "2026-10-28T10:00:00.000Z",
      },
      "shein-live": { commission: "12", fixed: "0", tax: "6", affiliate: "5", revisadoEm: "ontem" },
    },
    store,
  );
  assert.deepEqual(Object.keys(saved), ["tiktok-live"]);
  assert.deepEqual(Object.keys(S.readPresets()), ["tiktok-live"]);
  const live = S.effectivePresets("live");
  const tiktok = live.find(p => p.id === "tiktok-live");
  assert.equal(tiktok.commission, "7,5");
  assert.equal(tiktok.own, true);
  assert.equal(tiktok.label, "TikTok Live", "nome e canal vêm do exemplo");
  assert.equal(live.find(p => p.id === "shopee-live").own, false);
  assert.equal(P.presets.live[0].commission, "6,00", "os exemplos não mudam");
});

test("as taxas vão no backup e contam como alteração", () => {
  localStorage.data.clear();
  const store = S.load();
  const before = S.fingerprint(store);
  S.savePresets(
    { shopee: { commission: "15", fixed: "4,00", tax: "6", affiliate: "0", revisadoEm: "2026-10-28T10:00:00.000Z" } },
    store,
  );
  assert.notEqual(S.fingerprint(store), before);
  assert.ok(S.readMeta().lastChangeAt);
  const parsed = S.parseBackup(S.buildBackup(store, "2026-10-28T11:00:00.000Z"));
  assert.equal(parsed.presets.shopee.commission, "15");
  const legacy = JSON.parse(S.buildBackup(store, "2026-10-28T11:00:00.000Z"));
  delete legacy.presets;
  assert.equal(S.parseBackup(JSON.stringify(legacy)).presets, null, "backup antigo mantém as taxas atuais");
  S.savePresets({}, store);
  assert.equal(localStorage.getItem("precificador-rapido.presets.v1"), null);
  assert.equal(S.fingerprint(store), before);
});

test("rascunhos têm chave própria, e espaço cheio não estraga o histórico", () => {
  localStorage.data.clear();
  const store = S.load();
  const history = localStorage.getItem(S.key);
  assert.equal(S.writeDrafts({ versao: 1, savedAt: "x", entries: { a: { draft: {} } } }), true);
  assert.equal(S.readDrafts().entries.a.draft.constructor, Object);
  assert.equal(localStorage.getItem(S.key), history);
  assert.equal(S.writeDrafts(null), true);
  assert.equal(S.readDrafts(), null);
  const full = memoryStorage(history.length + 50);
  full.setItem(S.key, history);
  globalThis.localStorage = full;
  assert.equal(S.writeDrafts({ versao: 1, savedAt: "x", entries: { a: { draft: { name: "x".repeat(500) } } } }), false);
  assert.equal(full.getItem(S.key), history);
  globalThis.localStorage = memoryStorage();
  assert.ok(store.clients.length);
});
