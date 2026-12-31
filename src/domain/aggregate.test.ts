import { describe, expect, it } from "vitest";
import { summarizeDailyMoney, summarizePeriods, type PeriodSummary } from "./aggregate";
import { formatMetric } from "./format";
import { periodKey, type CalendarDay } from "./period";
import { MAX_CENTS, type MonthlyRecord } from "./record";

const TODAY: CalendarDay = { year: 2026, month: 10, day: 27 };
const LATER: CalendarDay = { year: 2030, month: 1, day: 1 };
const records: readonly MonthlyRecord[] = [
  {
    year: 2026,
    month: 10,
    pairsSold: 1250,
    revenueCents: 8_125_000,
    adsSpendCents: 1_062_500,
  },
  {
    year: 2026,
    month: 9,
    pairsSold: 1200,
    revenueCents: 7_800_000,
    adsSpendCents: 960_000,
  },
];
const keys = (...selected: readonly MonthlyRecord[]) => new Set(selected.map(periodKey));
const plain = (text: string) => text.replaceAll("\u00a0", " ");

function display(summary: PeriodSummary) {
  if (!summary.metrics) throw new Error("Expected a non-empty summary");
  return Object.fromEntries(
    Object.entries(summary.metrics).map(([id, metric]) => [
      id,
      plain(formatMetric(id as keyof typeof summary.metrics, metric)),
    ]),
  );
}

describe("soma dos meses selecionados", () => {
  it("média diária anual usa soma de totais dividida pela soma de dias", () => {
    const summary = summarizePeriods(records, keys(...records), LATER);
    const daily = summarizeDailyMoney(summary)!;
    expect(summary.days).toBe(61);
    expect(plain(formatMetric("revenue", daily.revenue))).toBe("R$ 2.610,66");
    expect(plain(formatMetric("ads", daily.ads))).toBe("R$ 331,56");
  });

  it("soma os dias parciais informados e preserva a precisão até exibir", () => {
    const partial = [records[1]!, { ...records[0]!, throughDay: 10 }];
    const summary = summarizePeriods(partial, keys(...partial), TODAY);
    const daily = summarizeDailyMoney(summary)!;
    expect(summary.days).toBe(40);
    expect(plain(formatMetric("revenue", daily.revenue))).toBe("R$ 3.981,25");
    expect(plain(formatMetric("ads", daily.ads))).toBe("R$ 505,63");
  });

  it("suspende a média anual quando um dos meses não tem divisor válido", () => {
    const mixed = [{ ...records[0]!, partCutoffs: [3, 4] }, records[1]!];
    const summary = summarizePeriods(mixed, keys(...mixed), TODAY);
    expect(summarizeDailyMoney(summary)).toEqual({
      revenue: { defined: false, reason: "noDays" },
      ads: { defined: false, reason: "noDays" },
    });
    expect(summarizeDailyMoney(summarizePeriods([], new Set(), TODAY))).toBeNull();
  });
  it("soma apenas os meses marcados e recalcula as seis métricas a partir dos totais", () => {
    const summary = summarizePeriods(records, keys(...records), TODAY);
    expect(summary.count).toBe(2);
    expect(summary.days).toBe(56);
    expect(summary.hasUncountedMonths).toBe(false);
    expect(display(summary)).toEqual({
      pairs: "2.450",
      revenue: "R$ 159.250,00",
      ads: "R$ 20.225,00",
      roas: "7,87x",
      adsPerPair: "R$ 8,26",
      avgPerDay: "43,8",
    });
  });

  it("uma única seleção tem exatamente os totais e as razões daquele mês", () => {
    const summary = summarizePeriods(records, keys(records[1]!), TODAY);
    expect(summary.count).toBe(1);
    expect(summary.days).toBe(30);
    expect(display(summary)).toMatchObject({
      pairs: "1.200",
      revenue: "R$ 78.000,00",
      ads: "R$ 9.600,00",
      avgPerDay: "40,0",
    });
  });

  it("três meses encerrados usam soma de dias e razões ponderadas pelos totais", () => {
    const closed = [
      { ...records[1]!, year: 2025 },
      { ...records[0]!, year: 2025 },
      {
        year: 2025,
        month: 11,
        pairsSold: 1350,
        revenueCents: 8_775_000,
        adsSpendCents: 1_077_500,
      },
    ];
    const summary = summarizePeriods(closed, keys(...closed), TODAY);
    expect(summary.count).toBe(3);
    expect(summary.days).toBe(91);
    expect(display(summary)).toEqual({
      pairs: "3.800",
      revenue: "R$ 247.000,00",
      ads: "R$ 31.000,00",
      avgPerDay: "41,8",
      roas: "7,97x",
      adsPerPair: "R$ 8,16",
    });
  });

  it("seleção vazia não inventa zero nem soma automaticamente todos os meses", () => {
    expect(summarizePeriods(records, new Set(), TODAY)).toEqual({
      count: 0,
      days: 0,
      metrics: null,
      hasUncountedMonths: false,
    });
  });

  it("ignora seleções antigas quando um mês foi excluído", () => {
    const selection = keys(...records);
    const summary = summarizePeriods([records[1]!], selection, TODAY);
    expect(summary.count).toBe(1);
    expect(display(summary).pairs).toBe("1.200");
    expect(summarizePeriods([], selection, TODAY).metrics).toBeNull();
  });

  it("identifica ano e mês completos e não mistura setembros de anos diferentes", () => {
    const older = { ...records[1]!, year: 2025, pairsSold: 7 };
    const summary = summarizePeriods([...records, older], new Set(["2025-09"]), TODAY);
    expect(summary.count).toBe(1);
    expect(display(summary).pairs).toBe("7");
  });

  it("ignora chaves inexistentes ou malformadas sem selecionar por aproximação", () => {
    const summary = summarizePeriods(records, new Set(["2026-08", "2026-9", "outubro", "2026-10"]), TODAY);
    expect(summary.count).toBe(1);
    expect(display(summary).pairs).toBe("1.250");
  });

  it("meses não consecutivos contam somente seus próprios dias", () => {
    const january = { ...records[0]!, month: 1, pairsSold: 31 };
    const march = { ...records[0]!, month: 3, pairsSold: 62 };
    const summary = summarizePeriods([january, march], keys(january, march), TODAY);
    expect(summary.days).toBe(62);
    expect(display(summary).avgPerDay).toBe("1,5");
  });

  it("soma dias exatos de fevereiro bissexto e da virada do ano", () => {
    const february = { ...records[0]!, year: 2024, month: 2, pairsSold: 290 };
    const december = { ...records[0]!, year: 2025, month: 12, pairsSold: 310 };
    const january = { ...records[0]!, year: 2026, month: 1, pairsSold: 310 };
    const selected = [february, december, january];
    const summary = summarizePeriods(selected, keys(...selected), TODAY);
    expect(summary.days).toBe(91);
    expect(display(summary).avgPerDay).toBe("10,0");
  });

  it("a média acompanha a data atual sem alterar valores nem a seleção", () => {
    const selection = keys(...records);
    const nextDay = { ...TODAY, day: 28 };
    expect(summarizePeriods(records, selection, nextDay).days).toBe(57);
    expect(display(summarizePeriods(records, selection, nextDay)).avgPerDay).toBe("43,0");
    expect(display(summarizePeriods(records, selection, { year: 2026, month: 11, day: 1 })).avgPerDay).toBe("40,2");
    expect([...selection]).toEqual(["2026-10", "2026-09"]);
  });

  it("ROAS e custo por par são razões dos totais, não soma nem média das razões mensais", () => {
    const a = {
      ...records[0]!,
      pairsSold: 1,
      revenueCents: 10_000,
      adsSpendCents: 100,
    };
    const b = {
      ...records[1]!,
      pairsSold: 99,
      revenueCents: 10_000,
      adsSpendCents: 9_900,
    };
    const summary = summarizePeriods([a, b], keys(a, b), TODAY);
    expect(display(summary)).toMatchObject({
      roas: "2,00x",
      adsPerPair: "R$ 1,00",
    });
  });

  it("totais zerados mantêm divisões indefinidas como travessão", () => {
    const zero = {
      ...records[1]!,
      pairsSold: 0,
      revenueCents: 0,
      adsSpendCents: 0,
    };
    const summary = summarizePeriods([zero], keys(zero), TODAY);
    expect(display(summary)).toEqual({
      pairs: "0",
      revenue: "R$ 0,00",
      ads: "R$ 0,00",
      avgPerDay: "0,0",
      roas: "—",
      adsPerPair: "—",
    });
    expect(summary.metrics?.roas).toEqual({ defined: false, reason: "noAds" });
    expect(summary.metrics?.adsPerPair).toEqual({
      defined: false,
      reason: "noPairs",
    });
  });

  it("mês futuro mantém totais selecionados mas não inventa uma média com dias de outro mês", () => {
    const future = { ...records[0]!, month: 11 };
    const selected = [records[1]!, future];
    const summary = summarizePeriods(selected, keys(...selected), TODAY);
    expect(summary.count).toBe(2);
    expect(summary.days).toBe(30);
    expect(summary.hasUncountedMonths).toBe(true);
    expect(summary.metrics?.avgPerDay).toEqual({
      defined: false,
      reason: "noDays",
    });
    expect(display(summary).pairs).toBe("2.450");
    expect(display(summary).avgPerDay).toBe("—");
  });

  it("dia primeiro também suspende a média se o mês corrente está selecionado", () => {
    const summary = summarizePeriods(records, keys(...records), {
      ...TODAY,
      day: 1,
    });
    expect(summary.hasUncountedMonths).toBe(true);
    expect(summary.days).toBe(30);
    expect(summary.metrics?.avgPerDay).toEqual({
      defined: false,
      reason: "noDays",
    });
  });

  it("soma centavos em BigInt mesmo quando o total excede o inteiro seguro do JavaScript", () => {
    const many = Array.from({ length: 101 }, (_, index): MonthlyRecord => ({
      year: 2020 + Math.floor(index / 12),
      month: (index % 12) + 1,
      pairsSold: 1,
      revenueCents: MAX_CENTS,
      adsSpendCents: MAX_CENTS,
    }));
    const summary = summarizePeriods(many, keys(...many), LATER);
    const expected = BigInt(MAX_CENTS) * 101n;
    expect(expected).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
    expect(summary.metrics?.revenue).toEqual({
      defined: true,
      value: { num: expected, den: 1n },
    });
    expect(summary.metrics?.ads).toEqual({
      defined: true,
      value: { num: expected, den: 1n },
    });
    expect(display(summary)).toMatchObject({ pairs: "101", roas: "1,00x" });
  });

  it("não altera os registros salvos, sua ordem ou a seleção", () => {
    const immutable = Object.freeze(records.map(record => Object.freeze({ ...record })));
    const selection = keys(...records);
    const before = JSON.stringify(immutable);
    summarizePeriods(immutable, selection, TODAY);
    expect(JSON.stringify(immutable)).toBe(before);
    expect([...selection]).toEqual(["2026-10", "2026-09"]);
  });
});
