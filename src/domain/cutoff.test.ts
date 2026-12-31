// Data de corte: resultados esperados escritos à mão.
import { describe, expect, it } from "vitest";
import { STORAGE_KEY, type StorageLike } from "../storage/base";
import {
  distributeWorkspaceMonth,
  initializeWorkspace,
  recordSetSignature,
  saveMarketRecord,
} from "../storage/workspace";
import { exportWorkspace, parseWorkspace, type WorkspaceResult } from "../storage/workspaceFormat";
import { summarizePeriods } from "./aggregate";
import { cutoffChoices, cutoffForSave, recordCutoff } from "./cutoff";
import { formatAverage, formatMetric } from "./format";
import { budgetFor, GENERAL, limitKey, scopedRecords, type MarketRecord, type Workspace } from "./marketplace";
import { buildMonthView } from "./metrics";
import { buildMonthProjection } from "./projection";

const NOV = { year: 2026, month: 11 };
const day = (d: number) => ({ ...NOV, day: d });
const rec = (pairsSold: number, revenueCents: number, adsSpendCents: number, extra: object = {}, p = NOV) => ({
  ...p,
  pairsSold,
  revenueCents,
  adsSpendCents,
  ...extra,
});
const mrec = (
  marketplaceId: string,
  pairs: number,
  revenue: number,
  ads: number,
  throughDay?: number,
): MarketRecord => ({
  clientId: "c",
  marketplaceId,
  ...NOV,
  pairsSold: pairs,
  revenueCents: revenue,
  adsSpendCents: ads,
  ...(throughDay ? { throughDay } : {}),
});
const workspace = (records: MarketRecord[], limits: Record<string, number> = {}): Workspace => ({
  schemaVersion: 4,
  dailyRecords: [],
  clients: [{ id: "c", name: "C" }],
  marketplaces: [
    { id: "legacy:c", clientId: "c", name: "Não separado", kind: "legacy" },
    { id: "A", clientId: "c", name: "A", kind: "marketplace" },
    { id: "B", clientId: "c", name: "B", kind: "marketplace" },
  ],
  records,
  limits,
});

describe("classificação da data de corte", () => {
  it.each([
    ["mês encerrado sem data", rec(1, 1, 1, {}, { year: 2026, month: 10 }), day(10), { kind: "complete", days: 31 }],
    [
      "mês encerrado até 19",
      rec(1, 1, 1, { throughDay: 19 }, { year: 2026, month: 10 }),
      day(10),
      { kind: "incomplete", days: 19 },
    ],
    ["em andamento sem data", rec(1, 1, 1), day(10), { kind: "assumed", days: 9 }],
    ["em andamento salvo até ontem", rec(1, 1, 1, { throughDay: 9 }), day(10), { kind: "saved", days: 9 }],
    ["em andamento salvo dias antes", rec(1, 1, 1, { throughDay: 3 }), day(10), { kind: "stale", days: 3 }],
    ["mês futuro", rec(1, 1, 1, {}, { year: 2026, month: 12 }), day(10), { kind: "future", days: 0 }],
    ["canais com datas diferentes", rec(1, 1, 1, { partCutoffs: [3, null] }), day(10), { kind: "mixed", days: null }],
    [
      "canal sem data e canal até ontem valem os mesmos dias",
      rec(1, 1, 1, { partCutoffs: [9, null] }),
      day(10),
      { kind: "assumed", days: 9 },
    ],
    [
      "encerrado: sem data e mês inteiro coincidem",
      rec(1, 1, 1, { partCutoffs: [null, 31] }, { year: 2026, month: 10 }),
      day(10),
      { kind: "complete", days: 31 },
    ],
  ])("%s", (_n, r, today, expected) => expect(recordCutoff(r, today)).toEqual(expected));
  it("ao salvar: padrão ontem, dia escolhido válido, nada no dia 1º nem fora do mês corrente", () => {
    expect([
      cutoffForSave(NOV, day(10), null),
      cutoffForSave(NOV, day(10), 3),
      cutoffForSave(NOV, day(10), 10),
      cutoffForSave(NOV, day(10), 0),
    ]).toEqual([9, 3, 9, 9]);
    expect(cutoffForSave(NOV, day(1), null)).toBeUndefined();
    const oct = { year: 2026, month: 10 };
    expect([
      cutoffForSave(oct, day(10), 19),
      cutoffForSave(oct, day(10), null),
      cutoffForSave(oct, day(10), 31),
      cutoffForSave({ year: 2026, month: 12 }, day(10), 5),
    ]).toEqual([19, undefined, undefined, undefined]);
    expect([
      cutoffChoices(NOV, day(10), null),
      cutoffChoices(NOV, day(1), null),
      cutoffChoices(oct, day(10), rec(1, 1, 1, { throughDay: 19 }, oct) as never),
      cutoffChoices(oct, day(10), null),
    ]).toEqual([{ max: 9, fullMonth: false }, null, { max: 31, fullMonth: true }, null]);
  });
  it("mantém a data salva ao editar um mês parcial, inclusive depois do fechamento", () => {
    const saved = rec(90, 585_000, 45_000, { throughDay: 3 });
    const december = { year: 2026, month: 12, day: 1 };
    expect(cutoffForSave(NOV, day(10), null, saved)).toBe(3);
    expect(cutoffForSave(NOV, december, null, saved)).toBe(3);
    expect(cutoffForSave(NOV, day(10), 9, saved)).toBe(9);
    expect(cutoffForSave(NOV, december, 30, saved)).toBeUndefined();
  });
  it("relógio atrasado não reduz artificialmente o divisor da projeção ou do teto", () => {
    const rows = [mrec("A", 40, 10_000, 1000, 4), mrec("B", 90, 20_000, 2000, 9)];
    const base = workspace(rows, { [limitKey("c", NOV)]: 500 });
    const records = scopedRecords(base, "c", GENERAL);
    expect(recordCutoff(records[0]!, day(5))).toEqual({ kind: "ahead", days: null });
    expect(buildMonthView(records, NOV, day(5)).metrics?.avgPerDay).toEqual({ defined: false, reason: "aheadCutoff" });
    expect(buildMonthProjection(records, NOV, day(5))).toMatchObject({ unavailable: "aheadCutoff", metrics: null });
    expect(budgetFor(base, "c", GENERAL, NOV, day(5))).toMatchObject({
      projectedCap: null,
      capSoFar: 65_000n,
      cutoffNote: "ahead",
    });
  });
});

describe("salvo em 04/11 com totais até 03/11 e reaberto em 10/11", () => {
  const saved = rec(90, 585_000, 45_000, { throughDay: 3 });
  it("média e projeção continuam usando 3 dias", () => {
    const p = buildMonthProjection([saved], NOV, day(10))!;
    expect([
      p.elapsedDays,
      p.through,
      p.cutoffKind,
      formatAverage(p.metrics!.pairs.daily),
      p.metrics!.pairs.closing.num / p.metrics!.pairs.closing.den,
    ]).toEqual([3, "03/11", "stale", "30,0", 900n]);
    expect(formatMetric("avgPerDay", buildMonthView([saved], NOV, day(10)).metrics!.avgPerDay)).toBe("30,0");
  });
  it("teto projetado pela data salva; dias restantes contam do calendário", () => {
    const base = workspace([mrec("A", 60, 390_000, 30_000, 3), mrec("B", 30, 195_000, 15_000, 3)], {
      [limitKey("c", NOV, "A")]: 400,
      [limitKey("c", NOV, "B")]: 600,
    });
    const b = budgetFor(base, "c", GENERAL, NOV, day(10));
    if (b.kind !== "ready") throw Error(b.kind);
    expect([
      b.capSoFar,
      b.projectedCap,
      b.remainingMonth,
      b.remainingDays,
      b.remainingDaily,
      b.forecastOverrun,
      b.cutoffNote,
    ]).toEqual([42_000n, 420_000n, 375_000n, 21, 17_857n, 30_000n, "stale"]);
  });
});

describe("canais com datas de corte diferentes", () => {
  const base = workspace([mrec("A", 60, 390_000, 30_000, 3), mrec("B", 30, 195_000, 15_000, 9)], {
    [limitKey("c", NOV, "A")]: 400,
    [limitKey("c", NOV, "B")]: 600,
  });
  it("visão geral não inventa um divisor único", () => {
    const records = scopedRecords(base, "c", GENERAL);
    expect(records[0]).toMatchObject({ pairsSold: 90, partCutoffs: [3, 9] });
    const view = buildMonthView(records, NOV, day(10));
    expect(view.metrics!.avgPerDay).toEqual({ defined: false, reason: "mixedCutoff" });
    expect(buildMonthProjection(records, NOV, day(10))!.unavailable).toBe("mixedCutoff");
  });
  it("teto soma cada canal pela própria data: 240.000 + 60.000 centavos", () => {
    const b = budgetFor(base, "c", GENERAL, NOV, day(10));
    if (b.kind !== "ready") throw Error(b.kind);
    expect([b.projectedCap, b.forecastOverrun]).toEqual([300_000n, 50_000n]); // Ads: 300.000 + 50.000
  });
  it("arredonda uma única vez a soma exata (2×30/7 + 2×30/9 = 15,238 → 15, não 8 + 6)", () => {
    const b = budgetFor(
      workspace([mrec("A", 2, 0, 0, 7), mrec("B", 2, 0, 0, 9)], { [limitKey("c", NOV)]: 1 }),
      "c",
      GENERAL,
      NOV,
      day(10),
    );
    expect(b.kind === "ready" && b.projectedCap).toBe(15n);
  });
  it("mesma data em todos os canais mantém a data no consolidado", () => {
    const same = scopedRecords(workspace([mrec("A", 1, 1, 1, 9), mrec("B", 1, 1, 1, 9)]), "c", GENERAL)[0]!;
    expect([same.throughDay, same.partCutoffs]).toEqual([9, undefined]);
  });
  it("canal antigo sem data e canal salvo até ontem não escondem a média", () => {
    const records = scopedRecords(workspace([mrec("A", 60, 0, 0), mrec("B", 30, 0, 0, 9)]), "c", GENERAL);
    expect(formatMetric("avgPerDay", buildMonthView(records, NOV, day(10)).metrics!.avgPerDay)).toBe("10,0");
  });
});

describe("mês encerrado salvo antes do fim", () => {
  const oct = rec(190, 0, 0, { throughDay: 19 }, { year: 2026, month: 10 });
  const sep = rec(300, 0, 0, {}, { year: 2026, month: 9 });
  it("compara pelo ritmo, não pelo total incompleto", () => {
    const v = buildMonthView([oct, sep], { year: 2026, month: 10 }, day(10));
    expect(v.comparison).toEqual({ kind: "proportional", days: 19, previousDays: 30 });
    expect(formatMetric("avgPerDay", v.metrics!.avgPerDay)).toBe("10,0");
    expect(v.variations!.pairs).toEqual({ available: true, tenthsOfPercent: 0n });
  });
  it("histórico e soma de meses usam os dias salvos", () => {
    expect(summarizePeriods([oct, sep], new Set(["2026-10", "2026-09"]), day(10)).days).toBe(49);
    const p = buildMonthProjection([rec(90, 0, 0, { throughDay: 9 }), oct, sep], NOV, day(10))!;
    expect([p.historyMonths, p.historyDays]).toEqual([2, 49]);
    const h = p.metrics!.pairs.versusPrevious; // 10/dia contra 190/19 = 10/dia
    expect(h).toEqual({ available: true, tenthsOfPercent: 0n });
  });
});

class Mem implements StorageLike {
  v = new Map<string, string>();
  getItem(k: string) {
    return this.v.get(k) ?? null;
  }
  setItem(k: string, x: string) {
    this.v.set(k, x);
  }
}
const ok = (r: WorkspaceResult) => {
  if (!r.ok) throw Error(r.reason);
  return r.base;
};

describe("gravação da data de corte", () => {
  const start = () => {
    const s = new Mem();
    s.setItem(STORAGE_KEY, JSON.stringify(workspace([mrec("legacy:c", 90, 585_000, 45_000)])));
    ok(initializeWorkspace(s));
    return s;
  };
  it("migração conserva lançamentos antigos sem data de corte", () => {
    const s = new Mem();
    const raw = JSON.stringify(workspace([mrec("legacy:c", 90, 585_000, 45_000)]));
    s.setItem(STORAGE_KEY, raw);
    ok(initializeWorkspace(s));
    expect(JSON.parse(s.getItem(STORAGE_KEY)!)).toEqual({ ...JSON.parse(raw), schemaVersion: 6 });
  });
  it("salva, exporta e reimporta com a data", () => {
    const s = start();
    const base = ok(
      saveMarketRecord(s, mrec("legacy:c", 100, 585_000, 45_000, 9), mrec("legacy:c", 90, 585_000, 45_000)),
    );
    expect(base.records[0]!.throughDay).toBe(9);
    expect(ok(parseWorkspace(exportWorkspace(base)))).toEqual(base);
  });
  it.each([0, 31, 1.5, "9"])("recusa data de corte inválida %s", bad => {
    const doc = JSON.parse(exportWorkspace(workspace([mrec("legacy:c", 1, 1, 1)])));
    doc.records[0].throughDay = bad;
    expect(parseWorkspace(JSON.stringify(doc)).ok).toBe(false);
  });
  it("só a data mudou em outra janela: conflito, rascunho mantido", () => {
    const s = start();
    ok(saveMarketRecord(s, mrec("legacy:c", 90, 585_000, 45_000, 9), mrec("legacy:c", 90, 585_000, 45_000)));
    expect(
      saveMarketRecord(s, mrec("legacy:c", 95, 585_000, 45_000, 9), mrec("legacy:c", 90, 585_000, 45_000)).ok,
    ).toBe(false);
  });
  it("Detalhar mês herda a data dos totais originais", () => {
    const s = start();
    const src = ok(
      saveMarketRecord(s, mrec("legacy:c", 90, 585_000, 45_000, 3), mrec("legacy:c", 90, 585_000, 45_000)),
    ).records;
    const base = ok(
      distributeWorkspaceMonth(
        s,
        "c",
        NOV,
        [mrec("A", 60, 390_000, 30_000), mrec("B", 30, 195_000, 15_000)],
        recordSetSignature(src),
      ),
    );
    expect(base.records.map(r => r.throughDay)).toEqual([3, 3]);
  });
});
