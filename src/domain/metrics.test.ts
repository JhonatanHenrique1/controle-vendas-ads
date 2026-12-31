import { describe, expect, it } from "vitest";
import { DEMO_CLIENTS, DEMO_RECORDS as ALL_DEMO_RECORDS } from "../testing/demo";
import { formatMetric, formatVariation } from "./format";
import {
  adsReason,
  buildMonthView,
  computeMetrics,
  computeDailyMetrics,
  computeVariation,
  METRIC_ORDER,
  variationTone,
  type MetricId,
} from "./metrics";
import type { CalendarDay, Period } from "./period";
import { ratio } from "./ratio";
import type { MonthlyRecord } from "./record";

const plain = (text: string) => text.replace(/ /g, " ");

/** Data bem depois de todos os meses usados: todos contam como meses encerrados. */
const LATER: CalendarDay = { year: 2030, month: 1, day: 1 };

function show(records: readonly MonthlyRecord[], period: Period, today: CalendarDay = LATER) {
  const view = buildMonthView(records, period, today);
  if (!view.metrics || !view.variations) throw new Error("mês sem registro");
  const { metrics, variations } = view;
  return Object.fromEntries(
    METRIC_ORDER.map(id => {
      const variation = variations[id];
      return [
        id,
        {
          value: plain(formatMetric(id, metrics[id])),
          variation: variation.available ? formatVariation(variation.tenthsOfPercent) : null,
          tone: variation.available ? variationTone(id, variation.tenthsOfPercent) : null,
        },
      ];
    }),
  ) as Record<MetricId, { value: string; variation: string | null; tone: string | null }>;
}

const OCT: Period = { year: 2026, month: 10 };
const DEMO_RECORDS = ALL_DEMO_RECORDS.filter(record => record.clientId === DEMO_CLIENTS[0]!.id);

describe("médias diárias de faturamento e Ads", () => {
  const record: MonthlyRecord = { ...OCT, pairsSold: 1250, revenueCents: 8_125_000, adsSpendCents: 1_062_500 };
  const money = (value: ReturnType<typeof computeDailyMetrics>) => [
    plain(formatMetric("revenue", value.revenue)),
    plain(formatMetric("ads", value.ads)),
  ];

  it("divide um mês completo pelos 31 dias reais e arredonda só na exibição", () => {
    const daily = computeDailyMetrics(record, LATER);
    expect(money(daily)).toEqual(["R$ 2.620,97", "R$ 342,74"]);
    expect(daily.revenue).toEqual({ defined: true, value: ratio(8_125_000, 31) });
    expect(daily.pairs).toEqual(computeMetrics(record, LATER).avgPerDay);
  });

  it.each([
    [2026, 28],
    [2028, 29],
  ])("usa o calendário de fevereiro/%i", (year, days) => {
    const february = { ...record, year, month: 2, revenueCents: days * 10000, adsSpendCents: days * 500 };
    expect(money(computeDailyMetrics(february, LATER))).toEqual(["R$ 100,00", "R$ 5,00"]);
  });

  it("conserva o divisor salvo ao consultar um mês parcial encerrado", () => {
    const partial = { ...record, throughDay: 10 };
    expect(money(computeDailyMetrics(partial, LATER))).toEqual(["R$ 8.125,00", "R$ 1.062,50"]);
  });

  it("totais até dia 3 continuam divididos por 3 nos dias seguintes", () => {
    const current = { ...record, month: 11, revenueCents: 585000, adsSpendCents: 45000, throughDay: 3 };
    expect(money(computeDailyMetrics(current, { year: 2026, month: 11, day: 6 }))).toEqual([
      "R$ 1.950,00",
      "R$ 150,00",
    ]);
    expect(money(computeDailyMetrics(current, { year: 2026, month: 11, day: 10 }))).toEqual([
      "R$ 1.950,00",
      "R$ 150,00",
    ]);
  });

  it("lançamento antigo sem corte usa os dias encerrados do mês corrente", () => {
    const current = { ...record, month: 11, revenueCents: 585000, adsSpendCents: 45000 };
    expect(money(computeDailyMetrics(current, { year: 2026, month: 11, day: 6 }))).toEqual(["R$ 1.170,00", "R$ 90,00"]);
  });

  it("zero é uma média válida mesmo sem pares vendidos", () => {
    expect(money(computeDailyMetrics({ ...record, pairsSold: 0, revenueCents: 0, adsSpendCents: 0 }, LATER))).toEqual([
      "R$ 0,00",
      "R$ 0,00",
    ]);
  });

  it("arredonda meio centavo uma única vez", () => {
    expect(
      money(computeDailyMetrics({ ...record, revenueCents: 100, adsSpendCents: 1, throughDay: 8 }, LATER)),
    ).toEqual(["R$ 0,13", "R$ 0,00"]);
  });

  it.each([
    [{ ...record, partCutoffs: [3, 4] }, LATER, "mixedCutoff"],
    [{ ...record, month: 11, throughDay: 9 }, { year: 2026, month: 11, day: 6 }, "aheadCutoff"],
    [{ ...record, month: 11 }, { year: 2026, month: 11, day: 1 }, "noDays"],
    [{ ...record, month: 12 }, { year: 2026, month: 11, day: 6 }, "noDays"],
  ] as const)("não inventa divisor para uma média indisponível", (row, today, reason) => {
    const daily = computeDailyMetrics(row, today);
    expect(daily.revenue).toEqual({ defined: false, reason });
    expect(daily.ads).toEqual({ defined: false, reason });
    expect(money(daily)).toEqual(["—", "—"]);
  });
});

describe("indicadores de referência", () => {
  it("outubro/2026 com a seed reproduz a tabela da especificação", () => {
    expect(show(DEMO_RECORDS, OCT)).toEqual({
      pairs: { value: "1.250", variation: "+4,2%", tone: "favorable" },
      revenue: { value: "R$ 81.250,00", variation: "+4,2%", tone: "favorable" },
      avgPerDay: { value: "40,3", variation: "+0,8%", tone: "favorable" },
      ads: { value: "R$ 10.625,00", variation: "+10,7%", tone: "neutral" },
      roas: { value: "7,65x", variation: "-5,9%", tone: "unfavorable" },
      adsPerPair: { value: "R$ 8,50", variation: "+6,3%", tone: "unfavorable" },
    });
  });

  it("outubro tem 31 dias: média 40,3, e não 41,6", () => {
    const metrics = computeMetrics(DEMO_RECORDS[0]!, LATER);
    expect(formatMetric("avgPerDay", metrics.avgPerDay)).toBe("40,3");
  });

  it("agosto não mostra percentuais, pois julho não existe", () => {
    const view = buildMonthView(DEMO_RECORDS, { year: 2026, month: 8 }, LATER);
    for (const id of METRIC_ORDER) {
      expect(view.variations?.[id]).toEqual({
        available: false,
        reason: "noPrevious",
      });
    }
  });

  it("sem setembro, outubro fica sem comparação e não usa agosto", () => {
    const withoutSeptember = DEMO_RECORDS.filter(record => record.month !== 9);
    const view = buildMonthView(withoutSeptember, OCT, LATER);
    expect(view.previousPeriod).toEqual({ year: 2026, month: 9 });
    expect(view.previousRecord).toBeNull();
    expect(Object.values(view.variations ?? {}).every(v => !v.available)).toBe(true);
  });

  it("janeiro compara com dezembro do ano anterior", () => {
    const records: MonthlyRecord[] = [
      {
        year: 2025,
        month: 12,
        pairsSold: 100,
        revenueCents: 100_000,
        adsSpendCents: 10_000,
      },
      {
        year: 2026,
        month: 1,
        pairsSold: 110,
        revenueCents: 100_000,
        adsSpendCents: 10_000,
      },
    ];
    const view = buildMonthView(records, { year: 2026, month: 1 }, LATER);
    expect(view.previousRecord?.year).toBe(2025);
    expect(show(records, { year: 2026, month: 1 }).pairs.variation).toBe("+10,0%");
  });

  it("fevereiro/2028 é bissexto: 290 pares ÷ 29 dias = 10,0", () => {
    const metrics = computeMetrics(
      {
        year: 2028,
        month: 2,
        pairsSold: 290,
        revenueCents: 0,
        adsSpendCents: 0,
      },
      LATER,
    );
    expect(formatMetric("avgPerDay", metrics.avgPerDay)).toBe("10,0");
  });

  it("editar um mês antigo recalcula a comparação do mês seguinte", () => {
    const before = show(DEMO_RECORDS, OCT).pairs.variation;
    const edited = DEMO_RECORDS.map((record, index) => (index === 1 ? { ...record, pairsSold: 1000 } : record));
    expect(before).toBe("+4,2%");
    expect(show(edited, OCT).pairs.variation).toBe("+25,0%");
  });
});

describe("mês em andamento: média até o dia anterior", () => {
  const october = DEMO_RECORDS.find(record => record.month === 10)!;
  const on = (day: number): CalendarDay => ({ year: 2026, month: 10, day });

  it("dia 27: divide pelos 26 dias já encerrados (1 a 26)", () => {
    const metrics = computeMetrics(october, on(27));
    expect(formatMetric("avgPerDay", metrics.avgPerDay)).toBe("48,1"); // 1.250 ÷ 26
  });

  it("dia 15: divide por 14 dias (1 a 14)", () => {
    const metrics = computeMetrics(october, on(15));
    expect(formatMetric("avgPerDay", metrics.avgPerDay)).toBe("89,3"); // 1.250 ÷ 14
  });

  it("dia 1º: nenhum dia encerrado, média indefinida", () => {
    expect(computeMetrics(october, on(1)).avgPerDay).toEqual({
      defined: false,
      reason: "noDays",
    });
  });

  it("mês futuro: média indefinida", () => {
    const november = { ...october, month: 11 };
    expect(computeMetrics(november, on(27)).avgPerDay).toEqual({
      defined: false,
      reason: "noDays",
    });
  });

  it("mês anterior continua com todos os dias", () => {
    const september = DEMO_RECORDS.find(record => record.month === 9)!;
    expect(formatMetric("avgPerDay", computeMetrics(september, on(27)).avgPerDay)).toBe("40,0");
  });

  it("variação da média compara o ritmo até ontem com o mês anterior inteiro", () => {
    // (1.250 ÷ 26) contra (1.200 ÷ 30): +20,2%
    expect(show(DEMO_RECORDS, OCT, on(27)).avgPerDay.variation).toBe("+20,2%");
  });

  it("valores dos totais e razões não dependem do dia de hoje", () => {
    const partial = show(DEMO_RECORDS, OCT, on(27));
    const complete = show(DEMO_RECORDS, OCT);
    for (const id of ["pairs", "revenue", "ads", "roas", "adsPerPair"] as const) {
      expect(partial[id].value).toBe(complete[id].value);
    }
  });

  it("totais comparados com o mês anterior proporcional aos dias contados (26 de 30)", () => {
    const partial = show(DEMO_RECORDS, OCT, on(27));
    // pares: 1.250 contra 1.200 × 26/30 = 1.040 → +20,2%
    expect(partial.pairs.variation).toBe("+20,2%");
    // faturamento: 81.250,00 contra 78.000,00 × 26/30 = 67.600,00 → +20,2%
    expect(partial.revenue.variation).toBe("+20,2%");
    // Ads: 10.625,00 contra 9.600,00 × 26/30 = 8.320,00 → +27,7% (neutro)
    expect(partial.ads).toMatchObject({ variation: "+27,7%", tone: "neutral" });
  });

  it("ROAS e Ads por par não dependem de dias: mesma variação do mês completo", () => {
    const partial = show(DEMO_RECORDS, OCT, on(27));
    const complete = show(DEMO_RECORDS, OCT);
    expect(partial.roas).toEqual(complete.roas);
    expect(partial.adsPerPair).toEqual(complete.adsPerPair);
  });

  it("informa o tipo de comparação usado", () => {
    expect(buildMonthView(DEMO_RECORDS, OCT, on(27)).comparison).toEqual({
      kind: "proportional",
      days: 26,
      previousDays: 30,
    });
    expect(buildMonthView(DEMO_RECORDS, OCT, LATER).comparison).toEqual({ kind: "full" });
  });

  it("dia 1º: sem dia encerrado, totais ficam sem comparação", () => {
    const view = buildMonthView(DEMO_RECORDS, OCT, on(1));
    for (const id of ["pairs", "revenue", "ads", "avgPerDay"] as const) {
      expect(view.variations?.[id].available).toBe(false);
    }
    expect(view.variations?.roas.available).toBe(true);
  });
});

describe("divisões indefinidas", () => {
  const base = { year: 2026, month: 6 };

  it("Ads = 0 e pares > 0: ROAS indefinido, Ads por par R$ 0,00", () => {
    const m = computeMetrics(
      {
        ...base,
        pairsSold: 10,
        revenueCents: 50_000,
        adsSpendCents: 0,
      },
      LATER,
    );
    expect(m.roas).toEqual({ defined: false, reason: "noAds" });
    expect(formatMetric("roas", m.roas)).toBe("—");
    expect(plain(formatMetric("adsPerPair", m.adsPerPair))).toBe("R$ 0,00");
  });

  it("Ads > 0, faturamento = 0 e pares = 0: ROAS 0,00x, Ads por par indefinido", () => {
    const m = computeMetrics(
      {
        ...base,
        pairsSold: 0,
        revenueCents: 0,
        adsSpendCents: 5_000,
      },
      LATER,
    );
    expect(formatMetric("roas", m.roas)).toBe("0,00x");
    expect(m.adsPerPair).toEqual({ defined: false, reason: "noPairs" });
    expect(formatMetric("adsPerPair", m.adsPerPair)).toBe("—");
  });

  it("Ads = 0 e pares = 0: ambos indefinidos", () => {
    const m = computeMetrics(
      {
        ...base,
        pairsSold: 0,
        revenueCents: 0,
        adsSpendCents: 0,
      },
      LATER,
    );
    expect(formatMetric("roas", m.roas)).toBe("—");
    expect(formatMetric("adsPerPair", m.adsPerPair)).toBe("—");
  });

  it("nenhum valor ou variação produz NaN ou Infinity", () => {
    const zeros = [0, 1].flatMap(p =>
      [0, 1].flatMap(r =>
        [0, 1].map(a => ({
          ...base,
          pairsSold: p,
          revenueCents: r,
          adsSpendCents: a,
        })),
      ),
    );
    for (const current of zeros) {
      for (const previous of zeros) {
        const records = [current, { ...previous, month: 5 }];
        const view = buildMonthView(records, base, LATER);
        for (const id of METRIC_ORDER) {
          const text = formatMetric(id, view.metrics![id]);
          const variation = view.variations![id];
          const shown = variation.available ? formatVariation(variation.tenthsOfPercent) : "";
          expect(`${text} ${shown}`).not.toMatch(/NaN|Infinity|∞/);
        }
      }
    }
  });
});

describe("variações", () => {
  const value = (num: number, den = 1) => ({
    defined: true as const,
    value: ratio(num, den),
  });

  it("oculta quando o valor anterior é zero", () => {
    expect(computeVariation(value(10), value(0))).toEqual({
      available: false,
      reason: "previousZero",
    });
  });

  it("oculta quando algum dos indicadores é indefinido", () => {
    const missing = { defined: false as const, reason: "noAds" as const };
    expect(computeVariation(missing, value(1)).available).toBe(false);
    expect(computeVariation(value(1), missing).available).toBe(false);
  });

  it("atual zero com anterior positivo dá -100,0%", () => {
    const variation = computeVariation(value(0), value(80));
    expect(variation.available && formatVariation(variation.tenthsOfPercent)).toBe("-100,0%");
  });

  it("arredonda +6,25% para +6,3% (metade para longe do zero, como o Intl)", () => {
    const variation = computeVariation(value(850), value(800));
    expect(variation.available && formatVariation(variation.tenthsOfPercent)).toBe("+6,3%");
  });

  it("variação que arredonda para zero é 0,0% neutro, sem sinal negativo", () => {
    const variation = computeVariation(value(10_000), value(10_001));
    expect(variation.available && formatVariation(variation.tenthsOfPercent)).toBe("0,0%");
    expect(variation.available && variationTone("pairs", variation.tenthsOfPercent)).toBe("neutral");
  });

  it("Ads por par caindo é favorável; gasto isolado em Ads fica neutro", () => {
    expect(variationTone("adsPerPair", -31n)).toBe("favorable");
    expect(variationTone("adsPerPair", 31n)).toBe("unfavorable");
    expect(variationTone("ads", 107n)).toBe("neutral");
    expect(variationTone("ads", -107n)).toBe("neutral");
    expect(variationTone("roas", -59n)).toBe("unfavorable");
  });
});

describe("motivo ao lado do gasto em Ads", () => {
  it.each([
    [1340n, 2000n, "favorable", "faturamento subiu mais que o gasto"],
    [300n, 100n, "unfavorable", "gasto subiu mais que o faturamento"],
    [300n, 0n, "unfavorable", "gasto subiu mais que o faturamento"],
    [300n, -100n, "unfavorable", "gasto subiu e o faturamento caiu"],
    [-200n, 50n, "favorable", "gastou menos e faturou igual ou mais"],
    [-200n, 0n, "favorable", "gastou menos e faturou igual ou mais"],
    [-600n, -200n, "favorable", "gasto caiu mais que o faturamento"],
    [-200n, -600n, "unfavorable", "faturamento caiu mais que o gasto"],
    [100n, 90n, "neutral", "sinais mistos"],
    [-100n, -120n, "neutral", "sinais mistos"],
  ] as const)("Ads %s e faturamento %s, tom %s", (ads, revenue, tone, reason) => {
    expect(adsReason(ads, revenue, tone)).toBe(reason);
  });

  it("sem variação do gasto ou sem base de faturamento, não inventa motivo", () => {
    expect(adsReason(0n, 150n, "neutral")).toBe("gasto estável");
    expect(adsReason(150n, null, "neutral")).toBe("faturamento sem base para comparar");
  });

  it.each([
    [100n, 100n],
    [101n, 100n],
    [1n, 0n],
    [-100n, -100n],
    [-99n, -100n],
    [100n, -50n],
  ])("Ads %s e faturamento %s: melhora sem dizer que um lado variou mais", (ads, revenue) => {
    expect(adsReason(ads, revenue, "favorable")).toBe("eficiência melhorou");
  });

  it.each([
    [100n, 100n],
    [99n, 100n],
    [-1n, 0n],
    [-100n, -100n],
    [-100n, -99n],
    [-100n, 50n],
  ])("Ads %s e faturamento %s: piora sem dizer que um lado variou mais", (ads, revenue) => {
    expect(adsReason(ads, revenue, "unfavorable")).toBe("eficiência piorou");
  });

  it("parar de anunciar ou variar tudo junto não é sinal misto", () => {
    expect(adsReason(-1000n, 200n, "neutral")).toBe("gasto em Ads zerado ou quase");
    expect(adsReason(-1000n, null, "neutral")).toBe("gasto em Ads zerado ou quase");
    expect(adsReason(200n, 200n, "neutral")).toBe("gasto e faturamento variaram juntos");
  });
});
