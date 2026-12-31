// @ts-expect-error -- o projeto não tem @types/node
import { readFileSync } from "node:fs";
// @ts-expect-error -- o projeto não tem @types/node
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKUP_DELAY, createPricingHost, runDailyPricingBackup } from "./pricingHost";

/**
 * Abre o Precificador com uma página de mentira: os mesmos scripts, na ordem do index.html, e só
 * dados inventados.
 */
const folder = new URL("../../precificador/src/", import.meta.url);
const read = (file: string): string => readFileSync(new URL(file, folder), "utf8");
const page = read("index.html");
const scripts = [...page.matchAll(/<script src="([^"]+)"/g)].map(match => ({ file: match[1]!, code: read(match[1]!) }));

const HISTORY = "precificador-rapido.v1";
const DRAFTS = "precificador-rapido.planilha-live.v1";

type Listener = (event: Record<string, unknown>) => unknown;
class FakeElement {
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  textContent = "";
  innerHTML = "";
  value = "";
  className = "";
  title = "";
  type = "";
  hidden = false;
  disabled = false;
  checked = false;
  open = false;
  onsubmit: Listener | null = null;
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly style = { setProperty() {} };
  readonly classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
  readonly isConnected = true;
  private readonly listeners = new Map<string, Listener[]>();
  get firstElementChild() {
    return this.children[0];
  }
  append(...nodes: FakeElement[]) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes: FakeElement[]) {
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, event: Record<string, unknown> = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener({ target: this, preventDefault() {}, ...event });
  }
  click() {
    this.emit("click");
  }
  focus() {}
  select() {}
  scrollIntoView() {}
  scrollTo() {}
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  closest(selector: string) {
    return selector.startsWith("[") ? null : this;
  }
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  get text(): string {
    return [this.textContent, ...this.children.map(child => child.text)].join(" ").trim();
  }
}

type Draft = Record<string, string | boolean>;
type Item = { id: string; draft: Draft; updatedAt: string };
type Client = {
  id: string;
  name: string;
  live: Item[];
  marketplace: Item[];
  rateOverrides?: unknown;
  worksheetChannels?: string[];
};
type Store = { version: 1; activeClientId: string; clients: Client[]; [mark: string]: unknown };
type Api = {
  saveAll(): boolean;
  pending(): { count: number; canKeep: boolean; clients: { id: string; name: string; count: number }[] };
  hasPending(): boolean;
  changedSinceBackup(): boolean;
  automaticBackup(name: string): Promise<string | null>;
};
type Host = {
  saveFile?: (name: string, text: string) => Promise<string>;
  saveDailyFile?: (name: string, text: string) => Promise<string>;
  readLatestBackup?: () => Promise<{ file: string; content: string } | null>;
  keepPrevious?: () => void;
  onSave?: () => void;
  onLeave?: () => void;
  shortcut?: (name: "palette") => void;
  register?: (api: Api) => void;
};

type Shown = {
  deleteRows(
    rows: { id: string; originalHash: string | null }[],
    restoreDrafts: () => void,
    mode: string,
  ): Promise<boolean>;
};

const AT = "2026-12-10T12:00:00.000Z";
const item = (id: string, name: string, changes: Draft = {}): Item => ({
  id,
  updatedAt: AT,
  draft: {
    name,
    image: "",
    pairs: "1",
    channel: "Shopee",
    preset: "shopee",
    cost: "30",
    price: "80",
    commission: "20",
    fixed: "4",
    tax: "8",
    ads: "",
    shipping: "",
    affiliate: "0",
    couponType: "percent",
    coupon: "",
    couponFunded: false,
    ...changes,
  },
});
const client = (id: string, name: string, marketplace: Item[] = [], extra: Partial<Client> = {}): Client => ({
  id,
  name,
  live: [],
  marketplace,
  ...extra,
});
const store = (...clients: Client[]): Store => ({ version: 1, activeClientId: clients[0]!.id, clients });
const backup = (dados: Store, extra: object = {}) =>
  JSON.stringify({
    formato: "precificador-rapido-backup",
    versao: 1,
    exportadoEm: "2026-12-12T17:32:00.000Z",
    dados,
    presets: {},
    ...extra,
  });
const rulesOf = () => open().rules;

function open({
  saved = {},
  data = new Map(Object.entries(saved)),
  host,
  native = true,
}: { saved?: Record<string, string>; data?: Map<string, string>; host?: Host; native?: boolean } = {}) {
  const elements = new Map<string, FakeElement>();
  const bySelector = new Map<string, FakeElement>();
  const body = new FakeElement();
  const registered: Api[] = [];
  const windowEvents = new FakeElement();
  const bridge =
    host || native
      ? {
          saveFile: async (name: string) => `C:\\Teste\\${name}`,
          saveDailyFile: async (name: string) => `C:\\Teste\\${name}`,
          readLatestBackup: async () => null,
          ...host,
          register: (api: Api) => {
            registered.push(api);
            host?.register?.(api);
          },
        }
      : null;
  const document = Object.assign(new FakeElement(), {
    body,
    title: "",
    documentElement: new FakeElement(),
    activeElement: body,
    hidden: false,
    getElementById(id: string) {
      if (!page.includes(`id="${id}"`)) return null; // o id precisa existir na página de verdade
      if (!elements.has(id)) {
        elements.set(
          id,
          Object.assign(new FakeElement(), { hidden: new RegExp(`id="${id}"[^>]*\\shidden`).test(page) }),
        );
      }
      return elements.get(id)!;
    },
    createElement: () => new FakeElement(),
    querySelector(selector: string) {
      if (!selector.startsWith(".")) return null;
      if (!bySelector.has(selector)) bySelector.set(selector, new FakeElement());
      return bySelector.get(selector)!;
    },
  });
  const self = Object.assign(windowEvents, {
    parent: { pricingHost: bridge },
    dispatchEvent(event: Event) {
      windowEvents.emit(event.type);
    },
    scrollTo() {},
    print() {},
  });
  const context = createContext({
    document,
    window: self,
    Event,
    location: { hash: "" },
    history: { replaceState() {} },
    console,
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, String(value));
      },
      removeItem: (key: string) => {
        data.delete(key);
      },
    },
    CSS: { escape: (value: string) => value },
    Option: function (this: FakeElement, text: string, value: string) {
      return Object.assign(new FakeElement(), { textContent: text, value });
    },
    URL: { createObjectURL: () => "blob:", revokeObjectURL() {} },
    Blob: class {},
    setTimeout: () => 0,
    clearTimeout() {},
  });
  let shown: Shown | undefined;
  for (const script of scripts) {
    runInContext(script.code, context, { filename: script.file });
    if (!script.file.endsWith("/worksheet.js")) continue;
    // A planilha recebe da tela as ações que ela pode pedir (excluir linhas, por exemplo).
    const worksheet = runInContext("PricingWorksheet", context);
    const show = worksheet.show;
    worksheet.show = (api: Shown) => {
      shown = api;
      return show(api);
    };
  }
  const element = (id: string) => document.getElementById(id)!;
  return {
    data,
    element,
    registered,
    window: windowEvents,
    document,
    sheet: runInContext("PricingWorksheet", context),
    rules: runInContext("PricingRules", context),
    context: () => shown!,
    saved: (): Store => JSON.parse(data.get(HISTORY) ?? "null"),
    notices: () => element("notifications").text,
    /** Escolhe um arquivo em Backup e espera a tela chegar à pergunta (ou terminar). */
    async choose(text: string, mode: "merge" | "replace") {
      element("import-mode").value = mode;
      element("import-file").emit("change", {
        target: { files: [{ name: "arquivo.json", size: text.length, text: async () => text }] },
      });
      await settle();
    },
    async answer(yes: boolean) {
      if (yes) element("modal-form").onsubmit?.({ preventDefault() {} });
      else element("modal-cancel").click();
      await settle();
    },
  };
}
const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

const current = () =>
  JSON.stringify(store(client("c1", "Loja Azul", [item("p1", "Produto A"), item("p2", "Produto B")])));
const other = store(client("c9", "Loja Verde", [item("p9", "Produto Z")]));

describe("importar só depois da cópia de segurança", () => {
  it("a cópia falhou: nada muda e o aviso diz isso", async () => {
    const before = current();
    const app = open({
      saved: { [HISTORY]: before },
      host: {
        saveFile: async () => {
          throw new Error("disco cheio");
        },
      },
    });
    await app.choose(backup(other), "replace");
    await app.answer(true);
    expect(app.data.get(HISTORY)).toBe(before);
    expect(app.notices()).toContain("A cópia de segurança não foi salva: disco cheio. Nada foi alterado.");
    expect(app.notices()).not.toContain("Backup importado");
  });

  it("espera a cópia terminar e mostra onde ela ficou", async () => {
    const before = current();
    let finish: (where: string) => void = () => {};
    const saveFile = vi.fn(
      (_name: string, _text: string) =>
        new Promise<string>(resolve => {
          finish = resolve;
        }),
    );
    const app = open({ saved: { [HISTORY]: before }, host: { saveFile } });
    await app.choose(backup(other), "replace");
    await app.answer(true);
    expect(app.data.get(HISTORY)).toBe(before);
    expect(saveFile.mock.calls[0]![0]).toMatch(/^precificador-seguranca-.+\.json$/);
    expect(JSON.parse(saveFile.mock.calls[0]![1]).dados).toEqual(JSON.parse(before));
    finish("C:\\Docs\\copia.json");
    await settle();
    expect(app.saved().clients).toEqual(other.clients);
    expect(app.notices()).toContain("C:\\Docs\\copia.json");
  });

  it("os dados mudaram durante a espera: nada é importado", async () => {
    const before = current();
    let finish: (where: string) => void = () => {};
    const app = open({
      saved: { [HISTORY]: before },
      host: {
        saveFile: () =>
          new Promise(resolve => {
            finish = resolve;
          }),
      },
    });
    await app.choose(backup(other), "replace");
    await app.answer(true);
    app.data.set(DRAFTS, '{"version":1,"clients":[]}');
    finish("x");
    await settle();
    expect(app.data.get(HISTORY)).toBe(before);
    expect(app.notices()).toContain("Os dados mudaram");
  });

  it("base danificada: o texto original só sai depois de guardado", async () => {
    const failing = open({
      saved: { [HISTORY]: "{pela metade" },
      host: {
        saveFile: async () => {
          throw new Error("sem permissão");
        },
      },
    });
    await failing.choose(backup(other), "replace");
    await failing.answer(true);
    expect(failing.data.get(HISTORY)).toBe("{pela metade");
    expect(failing.notices()).toContain("Nada foi alterado");

    const saveFile = vi.fn(async (name: string, _text: string) => `C:\\Docs\\${name}`);
    const working = open({ saved: { [HISTORY]: "{pela metade" }, host: { saveFile } });
    await working.choose(backup(other), "replace");
    await working.answer(true);
    expect(saveFile).toHaveBeenCalledWith("precificador-historico-preservado.json", "{pela metade");
    expect(working.saved().clients).toEqual(other.clients);
  });

  it("na versão navegador, a importação continua com o download da cópia", async () => {
    const app = open({ saved: { [HISTORY]: current() }, native: false });
    await app.choose(backup(other), "replace");
    await app.answer(true);
    expect(app.saved().clients).toEqual(other.clients);
  });
});

describe("abrir sem dados", () => {
  const latest = {
    file: "precificador-backup-automatico-2026-12-12.json",
    content: backup(
      store(client("c1", "Loja Azul", [item("p1", "Produto A"), item("p2", "Produto B")]), client("c2", "Loja Verde")),
    ),
  };

  it("não grava nada nem mostra preços que a pessoa não escolheu", async () => {
    const app = open();
    await settle();
    expect([...app.data.keys()]).toEqual([]);
    expect(app.element("empty-start").hidden).toBe(false);
    expect(app.element("area-excel").hidden).toBe(true);
    expect(app.element("restore-latest").hidden).toBe(true);
    expect(app.element("empty-start-text").text).toContain("Nenhum backup");
    expect(app.registered).toEqual([]);
  });

  it("oferece o último backup e restaura exatamente o que está nele", async () => {
    const app = open({ host: { readLatestBackup: async () => latest } });
    await settle();
    expect(app.element("empty-start-text").text).toMatch(/12\/12\/2026.*2 clientes e 2 precificações/);
    expect(app.element("restore-latest").hidden).toBe(false);
    expect([...app.data.keys()]).toEqual([]);
    app.element("restore-latest").click();
    await settle();
    expect(app.saved().clients).toEqual(JSON.parse(latest.content).dados.clients);
    expect(app.element("empty-start").hidden).toBe(true);
    expect(app.registered).toHaveLength(1);
    const reopened = open({ saved: Object.fromEntries(app.data) });
    expect(reopened.data.get(HISTORY)).toBe(app.data.get(HISTORY));
  });

  it("começar vazio pede para guardar o arquivo do dia e não traz nada de volta depois", async () => {
    const keepPrevious = vi.fn(() => {
      expect([...app.data.keys()]).toEqual([]);
    });
    const app = open({ host: { readLatestBackup: async () => latest, keepPrevious } });
    await settle();
    app.element("start-empty").click();
    await settle();
    expect(keepPrevious).toHaveBeenCalledTimes(1);
    expect(app.notices()).toContain("Os backups encontrados continuam em");
    expect(app.saved().clients.map(saved => [saved.name, saved.live.length, saved.marketplace.length])).toEqual([
      ["Meu cliente", 0, 0],
    ]);
    const reopened = open({ saved: Object.fromEntries(app.data) });
    expect(reopened.data.get(HISTORY)).toBe(app.data.get(HISTORY));
    expect(reopened.element("empty-start").hidden).toBe(true);
  });

  it("backup que não abre ou pasta inacessível: explica e deixa escolher outro arquivo", async () => {
    const broken = open({
      host: {
        readLatestBackup: async () => ({ file: "precificador-backup-automatico-2026-12-12.json", content: "{" }),
      },
    });
    await settle();
    expect(broken.element("empty-start-text").text).toContain("precificador-backup-automatico-2026-12-12.json");
    expect(broken.element("restore-latest").hidden).toBe(true);
    const denied = open({
      host: {
        readLatestBackup: async () => {
          throw new Error("acesso negado");
        },
      },
    });
    await settle();
    expect(denied.element("empty-start-text").text).toContain("acesso negado");
    await denied.choose(backup(other), "merge");
    expect(denied.saved().clients).toEqual(other.clients);
  });

  it("base que já existe abre sem mudar nada", async () => {
    const before = current();
    const app = open({ saved: { [HISTORY]: before } });
    await settle();
    expect(app.data.get(HISTORY)).toBe(before);
    expect(app.element("empty-start").hidden).toBe(true);
    expect(app.element("area-excel").hidden).toBe(false);
    expect(app.registered).toHaveLength(1);
  });
});

describe("substituir", () => {
  it("um backup antigo, sem as marcas, continua igual ao arquivo depois de reabrir", async () => {
    const app = open({ saved: { [HISTORY]: current() } });
    await app.choose(backup(other), "replace");
    await app.answer(true);
    const reopened = open({ saved: Object.fromEntries(app.data) });
    expect(reopened.saved().clients).toEqual(other.clients);
  });
});

describe("mesclar", () => {
  const withRates = { shopee: { tax: "8", revisadoEm: AT } };
  const incoming = store(
    client("c1", "Loja Azul", [item("p1", "Produto A", { price: "99" }), item("p3", "Produto C")], {
      rateOverrides: withRates,
      worksheetChannels: ["shopee"],
    }),
    client("c7", "Loja Nova", [item("p7", "Produto N")], { rateOverrides: withRates }),
  );

  it("diz antes o que entra e o que fica, e mantém taxas e preços atuais", async () => {
    const app = open({ saved: { [HISTORY]: current() } });
    await app.choose(backup(incoming), "merge");
    const question = app.element("modal-description").textContent;
    expect(question).toContain("2 precificações");
    expect(question).toContain("1 cliente novo");
    expect(question).toContain("1 precificação que já existe aqui fica como está");
    expect(question).toContain("Taxas e marketplaces de Loja Azul não mudam");
    await app.answer(true);
    const [blue, added] = app.saved().clients;
    expect(blue!.marketplace.map(row => [row.id, row.draft.price])).toEqual([
      ["p1", "80"],
      ["p2", "80"],
      ["p3", "80"],
    ]);
    expect(blue!.rateOverrides).toBeUndefined();
    expect(added).toEqual(incoming.clients[1]);
  });

  it("clientes com o mesmo nome: junta se a pessoa quiser", async () => {
    const twin = store(client("outro-id", "loja azul", [item("p5", "Produto E")]));
    const drafts = {
      [DRAFTS]: JSON.stringify({
        version: 1,
        clients: [
          [
            "outro-id",
            [{ id: "novo", originalHash: null, base: item("novo", "R").draft, values: { name: "Rascunho" } }],
          ],
        ],
      }),
    };
    const app = open({ saved: { [HISTORY]: current() } });
    await app.choose(backup(twin, { rascunhosLocais: drafts }), "merge");
    expect(app.element("modal-title").textContent).toContain("mesmo nome");
    await app.answer(true);
    await app.answer(true);
    expect(app.saved().clients.map(saved => [saved.name, saved.marketplace.length])).toEqual([["Loja Azul", 3]]);
    expect(JSON.parse(app.data.get(DRAFTS)!).clients[0][0]).toBe("c1");
  });

  it("clientes com o mesmo nome: separados ganham outro nome", async () => {
    const twin = store(client("outro-id", "Loja Azul", [item("p5", "Produto E")]));
    const app = open({ saved: { [HISTORY]: current() } });
    await app.choose(backup(twin), "merge");
    await app.answer(false);
    await app.answer(true);
    expect(app.saved().clients.map(saved => saved.name)).toEqual(["Loja Azul", "Loja Azul (do backup)"]);
  });

  it("separados ficam com as linhas do arquivo, mesmo com ids que já existem aqui", async () => {
    const rules = rulesOf();
    const changed = item("p1", "Produto A", { price: "123,45" });
    const twin = store(client("outro-id", "Loja Azul", [changed, item("p5", "Produto E")]));
    const edit = { id: "p1", mode: "marketplace", originalHash: rules.signature(changed), values: { price: "130" } };
    const fresh = {
      id: "novo",
      mode: "marketplace",
      originalHash: null,
      base: item("novo", "R").draft,
      values: { name: "Rascunho" },
    };
    const drafts = { [DRAFTS]: JSON.stringify({ version: 1, clients: [["outro-id", [edit, fresh]]] }) };
    const app = open({ saved: { [HISTORY]: current() } });
    await app.choose(backup(twin, { rascunhosLocais: drafts }), "merge");
    await app.answer(false);
    expect(app.element("modal-description").textContent).toContain("Entram 2 precificações e 1 cliente novo.");
    expect(app.element("modal-description").textContent).not.toContain("já existe aqui");
    await app.answer(true);
    const [blue, copy] = app.saved().clients;
    expect(blue).toEqual(JSON.parse(current()).clients[0]);
    expect(copy!.marketplace.map(row => [row.draft.name, row.draft.price])).toEqual([
      ["Produto A", "123,45"],
      ["Produto E", "80"],
    ]);
    expect(copy!.marketplace[0]!.id).not.toBe("p1");
    expect(copy!.marketplace[1]!.id).toBe("p5");
    // O rascunho acompanha a linha: dá para salvar, e nada fica preso fora da tela.
    const [, moved] = JSON.parse(app.data.get(DRAFTS)!).clients[0];
    expect(moved.map((entry: { id: string }) => entry.id)).toEqual([copy!.marketplace[0]!.id, "novo"]);
    expect(app.rules.prepare(app.saved(), "outro-id", moved).ok).toBe(true);
  });

  it("juntar o mesmo arquivo de novo não repete linhas, e o rascunho continua na linha certa", async () => {
    const changed = item("p1", "Produto A", { price: "123,45" });
    const twin = store(client("outro-id", "Loja Azul", [changed]));
    const app = open({ saved: { [HISTORY]: current() } });
    await app.choose(backup(twin), "merge");
    await app.answer(false);
    await app.answer(true);
    const onlyCopy = { ...app.saved(), clients: app.saved().clients.filter(saved => saved.id === "outro-id") };
    const edit = {
      id: "p1",
      mode: "marketplace",
      originalHash: rulesOf().signature(changed),
      values: { price: "130" },
    };
    const drafts = { [DRAFTS]: JSON.stringify({ version: 1, clients: [["outro-id", [edit]]] }) };
    const again = open({ saved: { [HISTORY]: JSON.stringify(onlyCopy) } });
    await again.choose(backup(twin, { rascunhosLocais: drafts }), "merge");
    await again.answer(true);
    expect(again.saved().clients[0]!.marketplace.map(row => row.draft.price)).toEqual(["123,45"]);
    const [, moved] = JSON.parse(again.data.get(DRAFTS)!).clients[0];
    expect(again.rules.prepare(again.saved(), "outro-id", moved).ok).toBe(true);
  });

  it("várias células coladas num campo de número são reconhecidas", () => {
    const { severalNumbers } = rulesOf() as unknown as { severalNumbers(text: string): boolean };
    for (const text of ["50\r\n60\r\n", "50\t60", "R$ 49,90\nR$ 59,90", "150\n200"])
      expect(severalNumbers(text)).toBe(true);
    for (const text of ["49,90\r\n", "1.234,56", "R$ 50,00", "1 234", "\t12"]) expect(severalNumbers(text)).toBe(false);
  });

  it("linha da carga inicial continua na planilha do cliente separado", async () => {
    // Duas bases com as mesmas linhas de Live em clientes de ids diferentes.
    const live = (): Item[] =>
      [item("demo1", "Teste A"), item("demo2", "Teste B")].map(row => ({ ...row, worksheetSourceId: "new" }));
    const here = store(client("c1", "Loja fictícia", [], { live: live() })),
      there = store(client("c2", "Loja fictícia", [], { live: live() }));
    const owner = there.clients[0]!;
    owner.live[0]!.draft.price = "123,45";
    const app = open({ saved: { [HISTORY]: JSON.stringify(here) } });
    await app.choose(backup(there), "merge");
    await app.answer(false);
    await app.answer(true);
    const copy = app.saved().clients.find(saved => saved.name === `${owner.name} (do backup)`)!;
    expect(copy.live.map(row => row.draft)).toEqual(owner.live.map(row => row.draft));
    expect(copy.live.every(row => app.rules.included(row))).toBe(true);
    const ids = app.saved().clients.flatMap(saved => saved.live.map(row => row.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("backup automático", () => {
  it("avisa o app a cada gravação e usa o arquivo do dia", async () => {
    const onSave = vi.fn();
    const saveDailyFile = vi.fn(async (name: string, _text: string) => `C:\\Docs\\${name}`);
    const app = open({
      saved: { [HISTORY]: JSON.stringify(store(client("c1", "Loja Azul"), client("c2", "Loja Verde"))) },
      host: { onSave, saveDailyFile },
    });
    expect(onSave).not.toHaveBeenCalled();
    const api = app.registered[0]!;
    expect(api.changedSinceBackup()).toBe(true);
    await api.automaticBackup("precificador-backup-automatico-2026-12-14.json");
    expect(saveDailyFile.mock.calls[0]![0]).toBe("precificador-backup-automatico-2026-12-14.json");
    expect(JSON.parse(saveDailyFile.mock.calls[0]![1]).dados).toEqual(app.saved());
    expect(api.changedSinceBackup()).toBe(false);

    app.element("new-client").click();
    app.element("modal-input").value = "Loja Nova";
    await app.answer(true);
    expect(app.saved().clients).toHaveLength(3);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(api.changedSinceBackup()).toBe(true);
  });

  it("o que foi gravado durante o backup continua contando como fora dele", async () => {
    let finish: (where: string) => void = () => {};
    const app = open({
      saved: { [HISTORY]: current() },
      host: {
        saveDailyFile: () =>
          new Promise(resolve => {
            finish = resolve;
          }),
      },
    });
    const api = app.registered[0]!;
    const writing = api.automaticBackup("precificador-backup-automatico-2026-12-14.json");
    app.element("new-client").click();
    app.element("modal-input").value = "Loja Nova";
    await app.answer(true);
    finish("x");
    await writing;
    expect(api.changedSinceBackup()).toBe(true);
  });

  it("falha aparece na tela uma vez, até voltar a funcionar", async () => {
    const app = open({
      saved: { [HISTORY]: current() },
      host: {
        saveDailyFile: async () => {
          throw new Error("disco cheio");
        },
      },
    });
    const api = app.registered[0]!;
    await expect(api.automaticBackup("precificador-backup-automatico-2026-12-14.json")).rejects.toThrow("disco cheio");
    await expect(api.automaticBackup("precificador-backup-automatico-2026-12-14.json")).rejects.toThrow("disco cheio");
    expect(app.element("notifications").children).toHaveLength(1);
    expect(app.notices()).toContain("O backup automático não foi feito: disco cheio");
  });

  it("ao sair da página, pede o backup que estava esperando", () => {
    const onLeave = vi.fn();
    const app = open({ saved: { [HISTORY]: current() }, host: { onLeave } });
    app.window.emit("pagehide");
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});

/** Pasta em memória com as regras do backup.rs e a ponte de verdade entre o app e o Precificador. */
function installed() {
  const day = { year: 2026, month: 12, day: 14 };
  const files = new Map<string, string>();
  const problem = { keeping: "" };
  const fresh = (name: string) => {
    let free = name;
    for (let copy = 2; files.has(free); copy++) free = name.replace(/\.json$/, `-${copy}.json`);
    return free;
  };
  const save = async (name: string, text: string) => {
    if (!text) throw new Error("conteúdo do arquivo do Precificador inválido");
    const free = fresh(name);
    files.set(free, text);
    return free;
  };
  return {
    files,
    problem,
    names: (name: string) =>
      (JSON.parse(files.get(name)!).dados as Store).clients.map(saved => `${saved.name}:${saved.marketplace.length}`),
    start(data: Map<string, string>, readLatest = true) {
      const storage = {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => {
          data.set(key, value);
        },
        removeItem: (key: string) => {
          data.delete(key);
        },
      };
      const host = createPricingHost({
        native: true,
        save,
        storage,
        today: () => day,
        onRegister: api => {
          void runDailyPricingBackup(api, storage, day);
        },
        saveDaily: async (name, text, keepPrevious) => {
          if (keepPrevious && files.has(name)) {
            if (problem.keeping) throw new Error(problem.keeping);
            files.set(fresh(name.replace("backup-automatico", "seguranca-automatico")), files.get(name)!);
          }
          files.set(name, text);
          return name;
        },
        readLatest: async () => {
          if (!readLatest) throw new Error("em uso");
          return files.has(TODAY) ? [TODAY, 1, files.get(TODAY)!] : null;
        },
      });
      return open({ data, host });
    },
  };
}
const TODAY = "precificador-backup-automatico-2026-12-14.json";
const KEPT = "precificador-seguranca-automatico-2026-12-14.json";

describe("o arquivo do dia anterior a uma perda fica guardado à parte", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const pause = async () => {
    await settle();
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY);
    await settle();
  };
  const two = () =>
    JSON.stringify(
      store(
        client("c1", "Loja Azul", [item("p1", "Produto A"), item("p2", "Produto B")]),
        client("c2", "Loja Verde", [item("p3", "Produto C")]),
      ),
    );
  const older = backup(store(client("c1", "Loja Azul", [item("p1", "Produto A", { price: "50" })])));
  const full = ["Loja Azul:2", "Loja Verde:1"];
  async function used() {
    const disk = installed(),
      data = new Map([[HISTORY, two()]]);
    const app = disk.start(data);
    await pause();
    expect([...disk.files.keys()]).toEqual([TODAY]);
    return { disk, data, app };
  }
  const remove = async (app: ReturnType<typeof open>, id: string) => {
    const button = Object.assign(new FakeElement(), { dataset: { clientDelete: id } });
    app.element("clients-body").emit("click", { target: button });
    await settle();
    await app.answer(true);
  };

  it("abrir sem dados e escolher outro arquivo", async () => {
    const { disk } = await used();
    const app = disk.start(new Map());
    await settle();
    await app.choose(older, "replace");
    await pause();
    expect(disk.names(TODAY)).toEqual(["Loja Azul:1"]);
    expect(disk.names(KEPT)).toEqual(full);
    expect(disk.files.size).toBe(2);
  });

  it("começar vazio, mesmo sem conseguir ler a pasta", async () => {
    const { disk } = await used();
    const app = disk.start(new Map(), false);
    await settle();
    app.element("start-empty").click();
    await pause();
    expect(disk.names(TODAY)).toEqual(["Meu cliente:0"]);
    expect(disk.names(KEPT)).toEqual(full);
  });

  it("histórico danificado trocado por um arquivo antigo", async () => {
    const { disk, data } = await used();
    data.set(HISTORY, "{pela metade");
    const app = disk.start(data);
    await app.choose(older, "replace");
    await app.answer(true);
    await pause();
    expect(disk.names(TODAY)).toEqual(["Loja Azul:1"]);
    expect(disk.names(KEPT)).toEqual(full);
  });

  it("excluir um cliente preserva a base atual e a diária anterior", async () => {
    const { disk, app } = await used();
    await remove(app, "c2");
    await pause();
    expect(disk.names(TODAY)).toEqual(["Loja Azul:2"]);
    expect(disk.names(KEPT)).toEqual(full);
    for (const name of ["Loja Nova", "Outra Loja"]) {
      app.element("new-client").click();
      app.element("modal-input").value = name;
      await app.answer(true);
      await pause();
    }
    expect(disk.names(TODAY)).toHaveLength(3);
    const safety = [...disk.files.keys()].find(name => /^precificador-seguranca-\d/.test(name))!;
    expect(disk.names(safety)).toEqual(full);
    expect([...disk.files.keys()]).toEqual([TODAY, safety, KEPT]);
  });

  it("fechar logo depois de excluir: o pedido vale na próxima abertura", async () => {
    const { disk, data, app } = await used();
    await remove(app, "c2");
    disk.start(new Map(data));
    await settle();
    expect(disk.names(TODAY)).toEqual(["Loja Azul:2"]);
    expect(disk.names(KEPT)).toEqual(full);
  });

  it("falha na cópia bloqueia exclusão de cliente e linhas sem remover rascunhos", async () => {
    const app = open({
      saved: { [HISTORY]: two() },
      host: {
        saveFile: async () => {
          throw Error("arquivo bloqueado");
        },
      },
    });
    await remove(app, "c2");
    expect(app.data.get(HISTORY)).toBe(two());
    const row = app.saved().clients[0]!.marketplace[0]!;
    expect(
      await app.context().deleteRows([{ id: "p1", originalHash: app.rules.signature(row) }], vi.fn(), "marketplace"),
    ).toBe(false);
    expect(app.data.get(HISTORY)).toBe(two());
    expect(app.notices()).toContain("Nada foi alterado");
  });

  it("não substitui uma base alterada enquanto a cópia estava em andamento", async () => {
    const data = new Map([[HISTORY, two()]]);
    const app = open({
      data,
      host: {
        saveFile: async () => {
          data.set(HISTORY, current());
          return "ok";
        },
      },
    });
    await remove(app, "c2");
    expect(data.get(HISTORY)).toBe(current());
    expect(app.notices()).toContain("dados mudaram");
  });

  it("mantém a opção de desfazer quando a cópia falha e permite repetir", async () => {
    const save = vi
      .fn(async () => "ok")
      .mockResolvedValueOnce("ok")
      .mockRejectedValueOnce(Error("disco cheio"));
    const app = open({ saved: { [HISTORY]: two() }, host: { saveFile: save } });
    await remove(app, "c2");
    app.element("undo-last").click();
    await settle();
    expect(app.saved().clients).toHaveLength(1);
    app.element("undo-last").click();
    await settle();
    expect(app.saved().clients).toHaveLength(2);
  });

  it("excluir linhas pede a cópia antes de gravar; descartar linha nova não pede", async () => {
    const saved: string[] = [];
    const app = open({
      saved: { [HISTORY]: two() },
      host: {
        keepPrevious: () => {
          saved.push(app.data.get(HISTORY)!);
        },
      },
    });
    const rows = app.saved().clients[0]!.marketplace;
    const api = app.context();
    expect(await api.deleteRows([{ id: "nova", originalHash: null }], () => {}, "marketplace")).toBe(true);
    expect(saved).toEqual([]);
    expect(
      await api.deleteRows([{ id: "p1", originalHash: app.rules.signature(rows[0]) }], () => {}, "marketplace"),
    ).toBe(true);
    expect(saved).toEqual([two()]);
    expect(app.saved().clients[0]!.marketplace.map(row => row.id)).toEqual(["p2"]);
  });

  it("substituir refaz o arquivo do dia sem esperar outra alteração", async () => {
    const { disk, app } = await used();
    await app.choose(older, "replace");
    await app.answer(true);
    await pause();
    expect(disk.names(TODAY)).toEqual(["Loja Azul:1"]);
    expect(disk.names(KEPT)).toEqual(full);
  });

  it("mesclar um arquivo que já tem tudo daqui também refaz o arquivo do dia", async () => {
    const { disk, app } = await used();
    const more = JSON.parse(two()) as Store;
    more.clients.push(client("c3", "Loja Nova", [item("p4", "Produto D")]));
    await app.choose(backup(more), "merge");
    await app.answer(true);
    await pause();
    expect(disk.names(TODAY)).toEqual([...full, "Loja Nova:1"]);
  });

  it("a cópia falhou: o arquivo do dia fica como estava e a tela avisa", async () => {
    const { disk, app } = await used();
    disk.problem.keeping = "disco cheio";
    await remove(app, "c2");
    await pause();
    expect(disk.names(TODAY)).toEqual(full);
    expect(app.notices()).toContain("O backup automático não foi feito: disco cheio");
    disk.problem.keeping = "";
    app.element("new-client").click();
    app.element("modal-input").value = "Loja Nova";
    await app.answer(true);
    await pause();
    expect(disk.names(TODAY)).toEqual(["Loja Azul:2", "Loja Nova:0"]);
    expect(disk.names(KEPT)).toEqual(full);
  });

  it("histórico gravado como texto vazio: não há o que guardar e o backup entra", async () => {
    const disk = installed();
    const app = disk.start(new Map([[HISTORY, ""]]));
    await app.choose(older, "replace");
    expect(app.element("modal-description").textContent).not.toContain("uma cópia");
    await app.answer(true);
    await pause();
    expect(app.saved().clients.map(saved => saved.name)).toEqual(["Loja Azul"]);
    expect(app.notices()).toContain("Backup importado");
    expect(app.notices()).not.toContain("Os dados de antes estão em");
    expect([...disk.files.keys()]).toEqual([TODAY]);
  });
});

describe("avisos da linha", () => {
  const { rules } = open();
  const hint = (changes: Draft) => {
    const draft = item("x", "Produto A", changes).draft;
    return rules.rowHints(rules.validate(draft, "marketplace").result);
  };

  it("comissão, taxa fixa e imposto em branco são avisados; frete e Ads não", () => {
    expect(hint({ commission: "", tax: "" })).toMatchObject({
      blank: ["commission", "tax"],
      text: "Comissão e imposto em branco: contam como zero.",
    });
    expect(hint({ fixed: " " })).toMatchObject({ blank: ["fixed"], text: "Taxa fixa em branco: conta como zero." });
    expect(hint({ commission: "", fixed: "", tax: "" }).text).toBe(
      "Comissão, taxa fixa e imposto em branco: contam como zero.",
    );
    expect(hint({ shipping: "", ads: "" })).toMatchObject({ blank: [], text: "" });
    expect(hint({ commission: "0", fixed: "0", tax: "0" }).text).toBe("");
  });

  it("preço sem a vírgula ou abaixo do custo pede conferência, sem impedir de salvar", () => {
    expect(hint({ cost: "27", price: "5490" }).text).toBe("Confira o preço: é mais de 10 vezes o custo.");
    expect(hint({ cost: "27", price: "20" }).text).toBe("Confira o preço: está abaixo do custo.");
    expect(hint({ cost: "27", price: "54,90" }).text).toBe("");
    expect(rules.validate(item("x", "Produto A", { cost: "27", price: "5490" }).draft, "marketplace").valid).toBe(true);
  });

  it("linha com erro mostra só o erro", () => {
    expect(hint({ cost: "", commission: "" }).text).toBe("");
  });

  it("Ads em porcentagem aparece junto ao Ads em reais", () => {
    expect(rules.adsPercentNote({ adsPercent: "5" }, "marketplace")).toBe("+ 5% do preço");
    expect(rules.adsPercentNote({ adsPercent: "0" }, "marketplace")).toBe("");
    expect(rules.adsPercentNote({}, "marketplace")).toBe("");
    expect(rules.adsPercentNote({ adsPercent: "5" }, "live")).toBe("");
  });
});

describe("padrões do marketplace", () => {
  const { rules } = open();
  const fields = ["tax", "commission", "fixed"];
  const preset = { tax: "10,00", commission: "12,00", fixed: "6,00" };

  it("diz de onde vem cada taxa", () => {
    expect(rules.defaultsOrigin({ ...preset, clientRates: { tax: "10,00", revisadoEm: AT } }, fields)).toBe(
      "Alíquota: deste cliente. Comissão e taxa fixa: exemplo do sistema, confira no seu contrato.",
    );
    expect(rules.defaultsOrigin({ ...preset, clientRates: { ...preset, revisadoEm: AT } }, fields)).toBe(
      "Alíquota, comissão e taxa fixa: deste cliente.",
    );
    expect(rules.defaultsOrigin({ ...preset, generalOwn: true, clientRates: { fixed: "6" } }, fields)).toBe(
      "Taxa fixa: deste cliente. Alíquota e comissão: padrão geral.",
    );
    expect(rules.defaultsOrigin(preset, fields)).toBe(
      "Alíquota, comissão e taxa fixa: exemplo do sistema, confira no seu contrato.",
    );
  });

  it("resume as taxas em uma linha", () => {
    expect(rules.defaultsSummary({ ...preset, tax: "8,75" }, fields)).toBe(
      "alíquota 8,75%, comissão 12%, taxa fixa R$\u00a06,00",
    );
    expect(rules.defaultsSummary({ ...preset, commission: "" }, fields)).toContain("comissão em branco");
  });
});

describe("linhas sem marketplace", () => {
  it("lista só o que não aparece em nenhuma aba", () => {
    const { rules } = open();
    const rows = [
      item("a", "Produto A"),
      item("b", "Produto B", { channel: "Personalizado", preset: "marketplace-custom" }),
      item("c", "Produto C", { channel: "Mercado Livre", preset: "" }),
      item("d", "Produto D", { channel: "Mercado Livre Premium", preset: "" }),
    ];
    expect(rules.unplaced(client("c1", "Loja Azul", rows)).map((row: Item) => row.id)).toEqual(["b", "c"]);
  });
});

describe("salvar tudo na planilha", () => {
  function pending(second = "110", conflict = false) {
    const a = item("a", "Produto A"),
      b = item("b", "Produto B");
    const signature = rulesOf().signature;
    const row = (product: Item, price: string) => ({
      id: product.id,
      mode: "marketplace",
      originalHash: signature(product),
      values: { price },
    });
    const data = new Map([
      [HISTORY, JSON.stringify(store(client("1", "Azul", [a]), client("2", "Verde", [b])))],
      [
        DRAFTS,
        JSON.stringify({
          version: 1,
          clients: [
            ["1", [row(a, "95")]],
            ["2", [{ ...row(b, second), ...(conflict ? { originalHash: "antigo" } : {}) }]],
          ],
        }),
      ],
    ]);
    const app = open({ data });
    return { app, data, api: app.registered[0]! };
  }

  it("restaura pendências de dois clientes e salva as duas linhas numa única gravação", () => {
    const { app, data, api } = pending();
    expect(api.hasPending()).toBe(true);
    expect(api.pending()).toMatchObject({ count: 2, canKeep: true });
    expect(app.element("ws-save-all").hidden).toBe(false);
    const writes = vi.spyOn(data, "set");
    app.element("ws-save-all").click();
    expect(writes.mock.calls.filter(([key]) => key === HISTORY)).toHaveLength(1);
    expect(app.saved().clients.map(c => c.marketplace[0]!.draft.price)).toEqual(["95", "110"]);
    expect(api.hasPending()).toBe(false);
    expect(app.element("ws-save-all").hidden).toBe(true);
    expect(data.has(DRAFTS)).toBe(false);
  });

  it.each([
    ["", false],
    ["110", true],
  ] as const)("falha em outra loja cancela todo o lote %s %s", (price, conflict) => {
    const { app, data, api } = pending(price, conflict);
    const before = [data.get(HISTORY), data.get(DRAFTS)];
    expect(api.saveAll()).toBe(false);
    expect([data.get(HISTORY), data.get(DRAFTS)]).toEqual(before);
    expect(app.notices()).toContain("Verde");
    expect(app.notices()).toContain("Produto B");
  });

  it("inclui os Padrões na mesma gravação e não permite manter valores só em memória", () => {
    const { app, api } = pending();
    const tax = app.element("ws-def-tax");
    tax.value = "9,5";
    tax.emit("input");
    expect(api.pending()).toMatchObject({ count: 3, canKeep: false });
    expect(api.saveAll()).toBe(true);
    expect(app.saved().clients[0]!.rateOverrides).toMatchObject({ "tiktok-live": { tax: "9,5" } });
    expect(api.pending().count).toBe(0);
  });

  it("Padrão inválido não grava nenhuma linha", () => {
    const { app, api, data } = pending();
    const before = data.get(HISTORY);
    const tax = app.element("ws-def-tax");
    tax.value = "101";
    tax.emit("input");
    expect(api.saveAll()).toBe(false);
    expect(data.get(HISTORY)).toBe(before);
    expect(api.hasPending()).toBe(true);
  });

  it("não apaga uma edição de outra janela", () => {
    const { data, api } = pending();
    data.set(DRAFTS, "outro");
    expect(api.pending().canKeep).toBe(false);
    expect(api.saveAll()).toBe(false);
    expect(data.get(DRAFTS)).toBe("outro");
  });

  it("falha de armazenamento preserva base e rascunhos", () => {
    const { data, api } = pending();
    const before = [data.get(HISTORY), data.get(DRAFTS)];
    const original = data.set.bind(data);
    vi.spyOn(data, "set").mockImplementation((key, value) => {
      if (key === HISTORY) throw Error("sem espaço");
      return original(key, value);
    });
    expect(api.saveAll()).toBe(false);
    expect([data.get(HISTORY), data.get(DRAFTS)]).toEqual(before);
    expect(api.hasPending()).toBe(true);
  });
});

describe("aparência do Precificador", () => {
  const view = "precificador-rapido.tela.v1";
  it("abre escuro e recolhido e guarda as preferências alteradas", () => {
    const app = open({ saved: { [HISTORY]: current() } });
    const root = app.document.documentElement;
    expect(root.dataset).toMatchObject({ theme: "dark", menu: "recolhido" });
    app.element("theme-toggle").click();
    app.element("menu-toggle").click();
    expect(app.element("theme-toggle").getAttribute("aria-pressed")).toBe("false");
    expect(app.element("menu-toggle").getAttribute("aria-expanded")).toBe("true");
    const reopened = open({ saved: { [HISTORY]: current(), [view]: app.data.get(view)! } });
    expect(reopened.document.documentElement.dataset).toMatchObject({ theme: "light", menu: "aberto" });
  });

  it("recupera o padrão quando a preferência local está ilegível", () => {
    const app = open({ saved: { [HISTORY]: current(), [view]: "{" } });
    expect(app.document.documentElement.dataset).toMatchObject({ theme: "dark", menu: "recolhido" });
  });
});

describe("ligação com Vendas e Ads", () => {
  type Linked = Api & {
    activeClient(): string | null;
    openClient(id: string): boolean;
    openSection(area: string): void;
    save(): boolean;
  };
  const two = () =>
    store(client("c1", "Loja Azul", [item("p1", "Produto A")]), client("c2", "Loja Verde", [item("p2", "Produto B")]));
  const start = (host?: Host, extra: Record<string, string> = {}) => {
    const app = open({ saved: { [HISTORY]: JSON.stringify(two()), ...extra }, ...(host ? { host } : {}) });
    return { app, api: app.registered[0]! as Linked };
  };

  it("abre a planilha do cliente pedido e informa qual está aberta", () => {
    const { app, api } = start();
    expect(api.activeClient()).toBe("c1");
    expect(api.openClient("c2")).toBe(true);
    expect(api.activeClient()).toBe("c2");
    expect(app.saved().activeClientId).toBe("c2");
    expect(api.openClient("sumiu")).toBe(false);
    expect(api.activeClient()).toBe("c2");
  });

  it("pedir o cliente que já está aberto não grava nada", () => {
    const { app, api } = start();
    const writes = vi.spyOn(app.data, "set");
    expect(api.openClient("c1")).toBe(true);
    expect(writes.mock.calls.filter(([key]) => key === HISTORY)).toHaveLength(0);
  });

  it("rascunho continua no cliente em que foi digitado", () => {
    const product = item("p1", "Produto A");
    const draft = {
      version: 1,
      clients: [
        [
          "c1",
          [{ id: "p1", mode: "marketplace", originalHash: rulesOf().signature(product), values: { price: "95" } }],
        ],
      ],
    };
    const { app, api } = start(undefined, { [DRAFTS]: JSON.stringify(draft) });
    expect(api.openClient("c2")).toBe(true);
    expect(api.pending()).toMatchObject({ count: 1, clients: [{ id: "c1", count: 1 }] });
    expect(JSON.parse(app.data.get(DRAFTS)!)).toEqual(draft);
  });

  it("abre a aba pedida", () => {
    const { app, api } = start();
    api.openSection("backup");
    expect(app.element("area-backup").hidden).toBe(false);
    expect(app.element("area-excel").hidden).toBe(true);
  });

  it("Ctrl+K chega à barra do topo; Ctrl+S salva a planilha aberta", () => {
    const asked: string[] = [];
    const product = item("p1", "Produto A");
    const draft = {
      version: 1,
      clients: [
        [
          "c1",
          [{ id: "p1", mode: "marketplace", originalHash: rulesOf().signature(product), values: { price: "95" } }],
        ],
      ],
    };
    const { app, api } = start({ shortcut: name => void asked.push(name) }, { [DRAFTS]: JSON.stringify(draft) });
    const press = (key: string) => {
      const preventDefault = vi.fn();
      app.document.emit("keydown", {
        key,
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
        preventDefault,
      });
      return preventDefault;
    };
    expect(press("k")).toHaveBeenCalled();
    expect(asked).toEqual(["palette"]);
    expect(press("s")).toHaveBeenCalled();
    expect(app.saved().clients[0]!.marketplace[0]!.draft.price).toBe("95");
    expect(api.hasPending()).toBe(false);
  });
});

describe("barra de alterações pendentes", () => {
  const product = item("p1", "Produto A");
  const edit = (id: string) => ({
    id,
    mode: "marketplace",
    originalHash: rulesOf().signature(product),
    values: { price: "95" },
  });
  const start = (owners: string[]) =>
    open({
      saved: {
        [HISTORY]: JSON.stringify(store(client("c1", "Loja Azul", [product]), client("c2", "Loja Verde", [product]))),
        [DRAFTS]: JSON.stringify({ version: 1, clients: owners.map(owner => [owner, [edit("p1")]]) }),
      },
    });

  it("some sem pendência e aparece com a contagem", () => {
    expect(start([]).element("ws-pending").hidden).toBe(true);
    const app = start(["c1"]);
    expect(app.element("ws-pending").hidden).toBe(false);
    expect(app.element("ws-review-title").textContent).toBe("Alterações pendentes (1)");
    expect(app.element("ws-save").hidden).toBe(false);
    expect(app.element("ws-save-all").hidden).toBe(true);
  });

  it("depois de salvar, o botão confirma antes de a barra sair", () => {
    const app = start(["c1"]);
    app.element("ws-save").click();
    expect(app.element("ws-save").textContent).toBe("✓ Salvo");
    expect(app.element("ws-save").disabled).toBe(true);
    expect(app.element("ws-pending").hidden).toBe(false);
    expect(app.element("ws-review").hidden).toBe(true);
  });

  it("pendência só em outro cliente oferece Salvar tudo, sem um botão que não faz nada", () => {
    const app = start(["c2"]);
    expect(app.element("ws-pending").hidden).toBe(false);
    expect(app.element("ws-save").hidden).toBe(true);
    expect(app.element("ws-save-all").hidden).toBe(false);
  });
});

describe("colar uma tabela na planilha", () => {
  type Plan = { ok: boolean; error?: string; created?: number; rows?: { field: string; value: string }[][] };
  type Paste = {
    pastedGrid(text: string): string[][] | null;
    planPaste(grid: string[][], at: { fields: string[]; available: number }): Plan;
    pasteTable(id: string, fields: string[], text: string): boolean;
  };
  const rules = () => rulesOf() as unknown as Paste;
  const FIELDS = ["name", "cost", "price"];

  it("reconhece linhas e colunas copiadas do Excel; uma célula só não é tabela", () => {
    const { pastedGrid } = rules();
    expect(pastedGrid("Bota\t50\t120\r\nTênis\t40\t99\r\n")).toEqual([
      ["Bota", "50", "120"],
      ["Tênis", "40", "99"],
    ]);
    expect(pastedGrid("50\n\n60\n")).toEqual([["50"], [""], ["60"]]);
    for (const text of ["49,90\r\n", "Bota Cano Alto", "\t12", "12\t", ""]) expect(pastedGrid(text)).toBeNull();
  });

  it("tira o cabeçalho e o R$, e deixa célula vazia como está", () => {
    const { pastedGrid, planPaste } = rules();
    const plan = planPaste(pastedGrid("Produto\tCusto\tPreço\nBota\tR$ 50,00\t1.234,56\nTênis\t\t99")!, {
      fields: FIELDS,
      available: 5,
    });
    expect(plan).toMatchObject({ ok: true, created: 0 });
    expect(plan.rows).toEqual([
      [
        { field: "name", value: "Bota" },
        { field: "cost", value: "50,00" },
        { field: "price", value: "1.234,56" },
      ],
      [
        { field: "name", value: "Tênis" },
        { field: "price", value: "99" },
      ],
    ]);
  });

  it.each([
    ["texto em campo de número", "Bota\tabc\t10", FIELDS, 5, "“abc”"],
    ["colunas a mais", "Bota\t1\t2\t3", FIELDS, 5, "4 colunas"],
    ["linhas a mais fora da coluna Produto", "1\n2\n3", ["cost", "price"], 2, "3 linhas"],
  ])("recusa tudo com %s", (_name, text, fields, available, message) => {
    const { pastedGrid, planPaste } = rules();
    const plan = planPaste(pastedGrid(text)!, { fields, available });
    expect(plan.ok).toBe(false);
    expect(plan.error).toContain(message);
    expect(plan.error).toContain("Nada foi colado");
  });

  it("preenche as linhas exibidas, cria as que faltam e deixa tudo como rascunho", () => {
    const products = [item("p1", "Produto A"), item("p2", "Produto B")];
    const app = open({
      saved: {
        [HISTORY]: JSON.stringify(store(client("c1", "Loja Azul", products, { worksheetChannels: ["shopee"] }))),
      },
    });
    const before = app.data.get(HISTORY);
    expect(
      (app.sheet as unknown as Paste).pasteTable(
        "p2",
        FIELDS,
        "Produto B\t35\t90\nProduto C\t20\t70\nProduto D\t25\t75",
      ),
    ).toBe(true);
    expect(app.data.get(HISTORY)).toBe(before);
    const [, drafts] = JSON.parse(app.data.get(DRAFTS)!).clients[0];
    expect(drafts.map((row: { values: object }) => row.values)).toEqual([
      { cost: "35", price: "90" }, // o nome colado é o que já estava salvo
      { name: "Produto C", cost: "20", price: "70" },
      { name: "Produto D", cost: "25", price: "75" },
    ]);
    expect(
      drafts
        .slice(1)
        .every(
          (row: { originalHash: null; base: Draft }) => row.originalHash === null && row.base.channel === "Shopee",
        ),
    ).toBe(true);
    expect(app.notices()).toContain("2 novas");
  });

  it("uma recusa não deixa nenhuma célula colada", () => {
    const app = open({
      saved: {
        [HISTORY]: JSON.stringify(
          store(client("c1", "Loja Azul", [item("p1", "Produto A")], { worksheetChannels: ["shopee"] })),
        ),
      },
    });
    expect((app.sheet as unknown as Paste).pasteTable("p1", FIELDS, "Produto X\t35\t90\nProduto Y\tcaro\t70")).toBe(
      false,
    );
    expect(app.data.has(DRAFTS)).toBe(false);
    expect(app.notices()).toContain("Nada foi colado");
  });
});
