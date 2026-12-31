// Auditoria 04/11/2026: resultados esperados escritos à mão (literais), sem reutilizar a função testada.
import { describe, expect, it } from "vitest";
import { formatMetric, formatMoney, formatMoneyRatio, formatAverage, formatVariation } from "../domain/format";
import { budgetFor, GENERAL, limitKey, scopedRecords, type MarketRecord, type Workspace } from "../domain/marketplace";
import { buildMonthView, variationTone, type MetricId } from "../domain/metrics";
import { buildMonthProjection } from "../domain/projection";
import { calendarDayFromDate, countedDays } from "../domain/period";
import { vi } from "vitest";

const rec = (year: number, month: number, pairsSold: number, revenueCents: number, adsSpendCents: number) => ({
  year,
  month,
  pairsSold,
  revenueCents,
  adsSpendCents,
});
const IDS: MetricId[] = ["pairs", "revenue", "avgPerDay", "ads", "roas", "adsPerPair"];
const shown = (v: ReturnType<typeof buildMonthView>) => IDS.map(id => formatMetric(id, v.metrics![id]));
const varied = (v: ReturnType<typeof buildMonthView>) =>
  IDS.map(id => {
    const x = v.variations![id];
    return x.available ? formatVariation(x.tenthsOfPercent) : "—";
  });

describe("auditoria: indicadores e comparações", () => {
  const sep = rec(2026, 9, 1200, 7_800_000, 960_000),
    oct = rec(2026, 10, 1250, 8_125_000, 1_062_500);
  it("outubro/2026 encerrado contra setembro", () => {
    const v = buildMonthView([oct, sep], { year: 2026, month: 10 }, { year: 2026, month: 11, day: 4 });
    expect(shown(v)).toEqual(
      ["1.250", "R$ 81.250,00", "40,3", "R$ 10.625,00", "7,65x", "R$ 8,50"].map(s =>
        s.replace(/ /g, " ").replace("1.250", "1.250"),
      ),
    );
    expect(varied(v)).toEqual(["+4,2%", "+4,2%", "+0,8%", "+10,7%", "-5,9%", "+6,3%"]);
    expect(variationTone("ads", 107n)).toBe("neutral");
    expect(variationTone("adsPerPair", 63n)).toBe("unfavorable");
    expect(variationTone("roas", -59n)).toBe("unfavorable");
  });
  it("fevereiro/2028 (29 dias) encerrado: 10,0 pares/dia; meses de 28, 30 e 31 dias", () => {
    const today = { year: 2029, month: 1, day: 15 };
    expect(
      formatMetric(
        "avgPerDay",
        buildMonthView([rec(2028, 2, 290, 0, 0)], { year: 2028, month: 2 }, today).metrics!.avgPerDay,
      ),
    ).toBe("10,0");
    expect(countedDays({ year: 2026, month: 2 }, today)).toBe(28);
    expect(countedDays({ year: 2026, month: 4 }, today)).toBe(30);
    expect(countedDays({ year: 2026, month: 12 }, today)).toBe(31);
  });
  it("mês futuro e dia 1º não têm ritmo; janeiro compara com dezembro anterior", () => {
    const fut = buildMonthView([rec(2026, 12, 10, 0, 0)], { year: 2026, month: 12 }, { year: 2026, month: 11, day: 4 });
    expect(fut.metrics!.avgPerDay.defined).toBe(false);
    const jan = buildMonthView(
      [rec(2027, 1, 10, 100, 10), rec(2026, 12, 31, 100, 10)],
      { year: 2027, month: 1 },
      { year: 2027, month: 1, day: 1 },
    );
    expect(jan.previousPeriod).toEqual({ year: 2026, month: 12 });
    expect(jan.metrics!.avgPerDay.defined).toBe(false);
    expect(jan.variations!.pairs).toEqual({ available: false, reason: "noDays" });
  });
  it("zero e indefinidos", () => {
    const a = buildMonthView(
      [rec(2026, 10, 10, 1000, 0)],
      { year: 2026, month: 10 },
      { year: 2026, month: 11, day: 4 },
    );
    expect([formatMetric("roas", a.metrics!.roas), formatMetric("adsPerPair", a.metrics!.adsPerPair)]).toEqual([
      "—",
      "R$ 0,00",
    ]);
    const b = buildMonthView([rec(2026, 10, 0, 0, 500)], { year: 2026, month: 10 }, { year: 2026, month: 11, day: 4 });
    expect([formatMetric("roas", b.metrics!.roas), formatMetric("adsPerPair", b.metrics!.adsPerPair)]).toEqual([
      "0,00x",
      "—",
    ]);
    const c = buildMonthView(
      [rec(2026, 10, 0, 0, 0), rec(2026, 9, 5, 5, 5)],
      { year: 2026, month: 10 },
      { year: 2026, month: 11, day: 4 },
    );
    expect(varied(c).slice(0, 2)).toEqual(["-100,0%", "-100,0%"]);
    const d = buildMonthView(
      [rec(2026, 10, 5, 5, 5), rec(2026, 9, 0, 0, 0)],
      { year: 2026, month: 10 },
      { year: 2026, month: 11, day: 4 },
    );
    expect(d.variations!.pairs).toEqual({ available: false, reason: "previousZero" });
  });
  it("lacuna: sem setembro, outubro fica sem variação; agosto entra no histórico identificado", () => {
    const recs = [rec(2026, 11, 90, 585_000, 45_000), rec(2026, 10, 310, 0, 0), rec(2026, 8, 310, 0, 0)];
    const v = buildMonthView(recs, { year: 2026, month: 10 }, { year: 2026, month: 11, day: 4 });
    expect(IDS.every(id => !v.variations![id].available)).toBe(true);
    const p = buildMonthProjection(recs, { year: 2026, month: 11 }, { year: 2026, month: 11, day: 4 })!;
    expect([p.historyMonths, p.historyDays]).toEqual([2, 62]);
    const h = p.metrics!.pairs.versusHistory; // 30/dia contra 620/62 = 10/dia
    expect(h.available && formatVariation(h.tenthsOfPercent)).toBe("+200,0%");
  });
});

describe("auditoria: novembro/2026 com relógio fixo em 04/11", () => {
  it("relógio controlado gera 04/11 e 3 dias encerrados", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 4, 10, 0, 0));
    const today = calendarDayFromDate(new Date());
    vi.useRealTimers();
    expect(today).toEqual({ year: 2026, month: 11, day: 4 });
    expect(countedDays({ year: 2026, month: 11 }, today)).toBe(3);
  });
  it("ritmo e fechamento estimado", () => {
    const p = buildMonthProjection(
      [rec(2026, 11, 90, 585_000, 45_000)],
      { year: 2026, month: 11 },
      { year: 2026, month: 11, day: 4 },
    )!;
    expect([p.elapsedDays, p.totalDays, p.through]).toEqual([3, 30, "03/11"]);
    const m = p.metrics!;
    expect([formatAverage(m.pairs.daily), formatMoneyRatio(m.revenue.daily), formatMoneyRatio(m.ads.daily)]).toEqual([
      "30,0",
      "R$ 1.950,00",
      "R$ 150,00",
    ]);
    expect([
      m.pairs.closing.num / m.pairs.closing.den,
      formatMoneyRatio(m.revenue.closing),
      formatMoneyRatio(m.ads.closing),
    ]).toEqual([900n, "R$ 58.500,00", "R$ 4.500,00"]);
  });
  it("teto por canal A (60 × R$ 4,00) e B (30 × R$ 6,00)", () => {
    const base: Workspace = {
      schemaVersion: 4,
      dailyRecords: [],
      clients: [{ id: "c", name: "C" }],
      marketplaces: [
        { id: "A", clientId: "c", name: "A", kind: "marketplace" },
        { id: "B", clientId: "c", name: "B", kind: "marketplace" },
      ],
      records: [
        { clientId: "c", marketplaceId: "A", ...rec(2026, 11, 60, 390_000, 30_000) },
        { clientId: "c", marketplaceId: "B", ...rec(2026, 11, 30, 195_000, 15_000) },
      ],
      limits: {
        [limitKey("c", { year: 2026, month: 11 }, "A")]: 400,
        [limitKey("c", { year: 2026, month: 11 }, "B")]: 600,
      },
    };
    const b = budgetFor(base, "c", GENERAL, { year: 2026, month: 11 }, { year: 2026, month: 11, day: 4 });
    if (b.kind !== "ready") throw Error(b.kind);
    expect([
      b.capSoFar,
      -b.balanceNow,
      b.projectedCap,
      b.remainingMonth,
      b.remainingDaily,
      b.forecastOverrun,
      b.remainingDays,
    ]).toEqual([42_000n, 3_000n, 420_000n, 375_000n, 13_888n, 30_000n, 27]);
    expect(formatMoney(b.remainingDaily!)).toBe("R$ 138,88");
    // Teto geral não substitui o específico; zero explícito difere de ausente; canal sem teto bloqueia o total.
    const geral = { ...base, limits: { ...base.limits, [limitKey("c", { year: 2026, month: 11 })]: 100 } };
    expect(
      (
        budgetFor(geral, "c", GENERAL, { year: 2026, month: 11 }, { year: 2026, month: 11, day: 4 }) as {
          capSoFar: bigint;
        }
      ).capSoFar,
    ).toBe(42_000n);
    const zero = {
      ...base,
      limits: {
        [limitKey("c", { year: 2026, month: 11 }, "A")]: 0,
        [limitKey("c", { year: 2026, month: 11 }, "B")]: 600,
      },
    };
    expect(
      (
        budgetFor(zero, "c", GENERAL, { year: 2026, month: 11 }, { year: 2026, month: 11, day: 4 }) as {
          capSoFar: bigint;
        }
      ).capSoFar,
    ).toBe(18_000n);
    const semB = { ...base, limits: { [limitKey("c", { year: 2026, month: 11 }, "A")]: 400 } };
    expect(budgetFor(semB, "c", GENERAL, { year: 2026, month: 11 }, { year: 2026, month: 11, day: 4 })).toEqual({
      kind: "missingLimit",
      names: ["B"],
    });
  });
  it("salvo em 04/11 e reaberto em 10/11 sem atualizar: o divisor avança em silêncio", () => {
    const recs = [rec(2026, 11, 90, 585_000, 45_000)];
    const p = buildMonthProjection(recs, { year: 2026, month: 11 }, { year: 2026, month: 11, day: 10 })!;
    expect([
      p.through,
      formatAverage(p.metrics!.pairs.daily),
      p.metrics!.pairs.closing.num / p.metrics!.pairs.closing.den,
    ]).toEqual(["09/11", "10,0", 300n]);
  });
});

// Propriedades com gerador determinístico (sem dependência nova).
function prng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}
describe("auditoria: propriedades da consolidação", () => {
  it("consolidado e teto não dependem da ordem dos canais (200 casos)", () => {
    const r = prng(7);
    for (let n = 0; n < 200; n++) {
      const k = 1 + Math.floor(r() * 5);
      const markets = Array.from({ length: k }, (_, i) => ({
        id: `m${i}`,
        clientId: "c",
        name: `M${i}`,
        kind: "marketplace" as const,
      }));
      const records: MarketRecord[] = markets.map(m => ({
        clientId: "c",
        marketplaceId: m.id,
        ...rec(2026, 11, Math.floor(r() * 1e6), Math.floor(r() * 1e10), Math.floor(r() * 1e9)),
      }));
      const limits = Object.fromEntries(
        markets.map(m => [limitKey("c", { year: 2026, month: 11 }, m.id), Math.floor(r() * 5000)]),
      );
      const base: Workspace = {
        schemaVersion: 4,
        dailyRecords: [],
        clients: [{ id: "c", name: "C" }],
        marketplaces: markets,
        records,
        limits,
      };
      const shuffled = { ...base, records: [...records].sort(() => r() - 0.5) };
      const total = (f: "pairsSold" | "revenueCents" | "adsSpendCents") => records.reduce((s, x) => s + x[f], 0);
      expect(scopedRecords(shuffled, "c", GENERAL)).toEqual([
        rec(2026, 11, total("pairsSold"), total("revenueCents"), total("adsSpendCents")),
      ]);
      const day = { year: 2026, month: 11, day: 1 + Math.floor(r() * 30) };
      expect(budgetFor(shuffled, "c", GENERAL, { year: 2026, month: 11 }, day)).toEqual(
        budgetFor(base, "c", GENERAL, { year: 2026, month: 11 }, day),
      );
    }
  });
});
