// Auditoria 04/11/2026: migração, isolamento, distribuição, importação e duas janelas (dados sintéticos).
import { describe, expect, it } from "vitest";
import { GENERAL, limitKey, scopedRecords, type MarketRecord } from "../domain/marketplace";
import { STORAGE_KEY, type StorageLike } from "../storage/base";
import {
  commitWorkspace,
  createMarketplace,
  createWorkspaceClient,
  distributeWorkspaceMonth,
  initializeWorkspace,
  loadWorkspace,
  recordSetSignature,
  removeWorkspaceMonth,
  SAFETY_KEY,
  saveMarketRecord,
  setWorkspaceLimit,
} from "../storage/workspace";
import { exportWorkspace, parseWorkspace, type WorkspaceResult } from "../storage/workspaceFormat";

class Mem implements StorageLike {
  v = new Map<string, string>();
  failOn: string | null = null;
  readFails = false;
  constructor(raw?: string) {
    if (raw !== undefined) this.v.set(STORAGE_KEY, raw);
  }
  getItem(k: string) {
    if (this.readFails) throw new Error("leitura");
    return this.v.get(k) ?? null;
  }
  setItem(k: string, x: string) {
    if (this.failOn === k || this.failOn === "*") throw new DOMException("cheio", "QuotaExceededError");
    this.v.set(k, x);
  }
}
const ok = (r: WorkspaceResult) => {
  if (!r.ok) throw Error(r.reason);
  return r.base;
};
const NOV = { year: 2026, month: 11 };
const v2 = JSON.stringify({
  schemaVersion: 2,
  clients: [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ],
  records: [
    { clientId: "a", ...NOV, pairsSold: 90, revenueCents: 585_000, adsSpendCents: 45_000 },
    { clientId: "b", ...NOV, pairsSold: 7, revenueCents: 70_000, adsSpendCents: 0 },
    { clientId: "a", year: 2026, month: 10, pairsSold: 1250, revenueCents: 8_125_000, adsSpendCents: 1_062_500 },
  ],
});
const rec = (
  clientId: string,
  marketplaceId: string,
  pairsSold: number,
  revenueCents: number,
  adsSpendCents: number,
  p = NOV,
): MarketRecord => ({ clientId, marketplaceId, ...p, pairsSold, revenueCents, adsSpendCents });

describe("migração e recuperação", () => {
  it("abrir duas vezes não duplica canais, não repõe exemplos e não perde registros", () => {
    const s = new Mem(v2);
    const a = ok(initializeWorkspace(s));
    const raw = s.getItem(STORAGE_KEY);
    const b = ok(initializeWorkspace(s));
    expect(s.getItem(STORAGE_KEY)).toBe(raw);
    expect(b).toEqual(a);
    expect(a.marketplaces).toHaveLength(8);
    expect(a.records).toHaveLength(3);
    expect(JSON.parse(s.getItem(SAFETY_KEY)!)).toHaveLength(1);
  });
  it.each([
    ["JSON truncado", v2.slice(0, 50)],
    ["versão desconhecida", JSON.stringify({ schemaVersion: 9, records: [] })],
    ["texto vazio", ""],
  ])("%s: nada é gravado e o conteúdo é preservado", (_n, raw) => {
    const s = new Mem(raw);
    expect(initializeWorkspace(s).ok).toBe(false);
    expect(s.getItem(STORAGE_KEY)).toBe(raw);
    expect(s.getItem(SAFETY_KEY)).toBeNull();
  });
  it("falha de leitura não grava nada", () => {
    const s = new Mem(v2);
    s.readFails = true;
    expect(initializeWorkspace(s).ok).toBe(false);
    s.readFails = false;
    expect(s.getItem(STORAGE_KEY)).toBe(v2);
  });
  it("quota na gravação principal após a cópia de segurança mantém a base v2 intacta", () => {
    const s = new Mem(v2);
    s.failOn = STORAGE_KEY;
    expect(initializeWorkspace(s).ok).toBe(false);
    expect(s.getItem(STORAGE_KEY)).toBe(v2);
  });
});

describe("isolamento entre clientes com canais de mesmo nome", () => {
  it("editar e excluir em A não muda B (formulário, consolidado, teto e exportação)", () => {
    const s = new Mem(v2);
    ok(initializeWorkspace(s));
    ok(
      distributeWorkspaceMonth(
        s,
        "a",
        NOV,
        [rec("a", "shopee:a", 90, 585_000, 45_000)],
        recordSetSignature([rec("a", "legacy:a", 90, 585_000, 45_000)]),
      ),
    );
    ok(
      distributeWorkspaceMonth(
        s,
        "b",
        NOV,
        [rec("b", "shopee:b", 7, 70_000, 0)],
        recordSetSignature([rec("b", "legacy:b", 7, 70_000, 0)]),
      ),
    );
    ok(setWorkspaceLimit(s, "b", NOV, "shopee:b", 500));
    const before = JSON.stringify([
      ok(initializeWorkspace(s)).records.filter(r => r.clientId === "b"),
      scopedRecords(ok(initializeWorkspace(s)), "b", GENERAL),
    ]);
    ok(saveMarketRecord(s, rec("a", "shopee:a", 91, 585_001, 45_001), rec("a", "shopee:a", 90, 585_000, 45_000)));
    ok(setWorkspaceLimit(s, "a", NOV, "shopee:a", 0));
    ok(removeWorkspaceMonth(s, "a", "shopee:a", NOV));
    const after = ok(initializeWorkspace(s));
    expect(JSON.stringify([after.records.filter(r => r.clientId === "b"), scopedRecords(after, "b", GENERAL)])).toBe(
      before,
    );
    expect(after.limits[limitKey("b", NOV, "shopee:b")]).toBe(500);
    expect(JSON.parse(exportWorkspace(after)).records.filter((r: MarketRecord) => r.clientId === "b")).toHaveLength(1);
  });
});

describe("Detalhar mês", () => {
  const setup = () => {
    const s = new Mem(v2);
    ok(initializeWorkspace(s));
    return { s, sig: recordSetSignature([rec("a", "legacy:a", 90, 585_000, 45_000)]) };
  };
  it.each([
    ["um centavo a menos", [rec("a", "shopee:a", 60, 390_000, 30_000), rec("a", "meli:a", 30, 194_999, 15_000)]],
    ["um par a mais", [rec("a", "shopee:a", 61, 390_000, 30_000), rec("a", "meli:a", 30, 195_000, 15_000)]],
    ["canal repetido", [rec("a", "shopee:a", 60, 390_000, 30_000), rec("a", "shopee:a", 30, 195_000, 15_000)]],
    ["canal de outro cliente", [rec("a", "shopee:a", 60, 390_000, 30_000), rec("a", "meli:b", 30, 195_000, 15_000)]],
    ["Não separado como destino", [rec("a", "legacy:a", 90, 585_000, 45_000)]],
  ])("%s é recusado e o original continua salvo", (_n, parts) => {
    const { s, sig } = setup();
    const raw = s.getItem(STORAGE_KEY);
    expect(distributeWorkspaceMonth(s, "a", NOV, parts, sig).ok).toBe(false);
    expect(s.getItem(STORAGE_KEY)).toBe(raw);
  });
  it("edição concorrente do original invalida a distribuição", () => {
    const { s, sig } = setup();
    ok(saveMarketRecord(s, rec("a", "legacy:a", 95, 585_000, 45_000), rec("a", "legacy:a", 90, 585_000, 45_000)));
    expect(distributeWorkspaceMonth(s, "a", NOV, [rec("a", "shopee:a", 90, 585_000, 45_000)], sig).ok).toBe(false);
  });
  it("sucesso conserva os três totais e não conta o mês duas vezes", () => {
    const { s, sig } = setup();
    const base = ok(
      distributeWorkspaceMonth(
        s,
        "a",
        NOV,
        [rec("a", "shopee:a", 60, 390_000, 30_000), rec("a", "meli:a", 30, 195_000, 15_000)],
        sig,
      ),
    );
    expect(scopedRecords(base, "a", GENERAL).find(r => r.month === 11)).toEqual({
      ...NOV,
      pairsSold: 90,
      revenueCents: 585_000,
      adsSpendCents: 45_000,
    });
  });
});

describe("importação e exportação", () => {
  it("ida e volta com tetos gerais, específicos e zero (100 bases geradas)", () => {
    let seed = 3;
    const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < 100; n++) {
      const s = new Mem();
      ok(initializeWorkspace(s));
      const c = ok(createWorkspaceClient(s, `Cliente ${n}`)).clients.at(-1)!.id;
      ok(createMarketplace(s, c, "Loja própria"));
      for (let m = 1; m <= 1 + Math.floor(r() * 12); m++)
        ok(
          saveMarketRecord(
            s,
            rec(c, `shopee:${c}`, Math.floor(r() * 1e6), Math.floor(r() * 1e12), Math.floor(r() * 1e10), {
              year: 2025,
              month: m,
            }),
            null,
          ),
        );
      ok(setWorkspaceLimit(s, c, NOV, GENERAL, Math.floor(r() * 1000)));
      ok(setWorkspaceLimit(s, c, NOV, `meli:${c}`, 0));
      const base = loadWorkspace(s);
      if (base.status !== "ready") throw Error();
      const back = ok(parseWorkspace(exportWorkspace(base.base)));
      expect(back).toEqual(base.base);
      expect(exportWorkspace(back).replace(/"exportedAt".*/, "")).toBe(
        exportWorkspace(base.base).replace(/"exportedAt".*/, ""),
      );
    }
  });
  it.each([
    [
      "ID de cliente duplicado",
      (b: any) => {
        b.clients.push({ ...b.clients[0] });
      },
    ],
    [
      "lançamento órfão",
      (b: any) => {
        b.records.push({ ...b.records[0], clientId: "x", marketplaceId: "legacy:x" });
      },
    ],
    [
      "tipo incorreto",
      (b: any) => {
        b.records[0].pairsSold = "90";
      },
    ],
    [
      "número inseguro",
      (b: any) => {
        b.records[0].revenueCents = 2 ** 53;
      },
    ],
    [
      "fração de centavo",
      (b: any) => {
        b.records[0].adsSpendCents = 1.5;
      },
    ],
    [
      "negativo",
      (b: any) => {
        b.records[0].pairsSold = -1;
      },
    ],
    [
      "teto de canal de outro cliente",
      (b: any) => {
        b.limits[limitKey("a", NOV, "shopee:b")] = 1;
      },
    ],
  ])("%s é recusado e a base atual não muda", (_n, spoil) => {
    const s = new Mem(v2);
    const base = ok(initializeWorkspace(s));
    const raw = s.getItem(STORAGE_KEY);
    const bad = JSON.parse(exportWorkspace(base));
    spoil(bad);
    expect(parseWorkspace(JSON.stringify(bad)).ok).toBe(false);
    expect(s.getItem(STORAGE_KEY)).toBe(raw);
  });
  it("campos inesperados são descartados, nunca gravados", () => {
    const s = new Mem(v2);
    const base = ok(initializeWorkspace(s));
    const extra = JSON.parse(exportWorkspace(base));
    extra.hack = "<img src=x onerror=alert(1)>";
    extra.records[0].roas = 9;
    const parsed = ok(parseWorkspace(JSON.stringify(extra)));
    expect(JSON.stringify(parsed)).not.toContain("hack");
    expect(JSON.stringify(parsed)).not.toContain("roas");
  });
});

describe("duas janelas na mesma base", () => {
  it("mesmo mês: a segunda gravação baseada em valor antigo é recusada", () => {
    const s = new Mem(v2);
    ok(initializeWorkspace(s));
    const orig = rec("a", "legacy:a", 90, 585_000, 45_000);
    ok(saveMarketRecord(s, rec("a", "legacy:a", 100, 585_000, 45_000), orig));
    expect(saveMarketRecord(s, rec("a", "legacy:a", 110, 585_000, 45_000), orig).ok).toBe(false);
  });
  it("meses diferentes: as duas alterações legítimas sobrevivem", () => {
    const s = new Mem(v2);
    ok(initializeWorkspace(s));
    ok(saveMarketRecord(s, rec("a", "legacy:a", 100, 585_000, 45_000), rec("a", "legacy:a", 90, 585_000, 45_000)));
    ok(saveMarketRecord(s, rec("a", "legacy:a", 1, 2, 3, { year: 2026, month: 9 }), null));
    const b = ok(initializeWorkspace(s));
    expect(b.records.filter(r => r.clientId === "a")).toHaveLength(3);
  });
  it("restauração confirmada depois de mudança em outra janela é recusada", () => {
    const s = new Mem(v2);
    const base = ok(initializeWorkspace(s));
    const seen = s.getItem(STORAGE_KEY);
    ok(saveMarketRecord(s, rec("a", "legacy:a", 1, 1, 1, { year: 2026, month: 8 }), null));
    expect(commitWorkspace(s, base, "importar", seen, true).ok).toBe(false);
  });
});
