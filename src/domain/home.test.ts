import { describe, expect, it } from "vitest";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { adsShare, clientOverviews, homePeriod, homeTotals, totalsNote } from "./home";
import type { MarketRecord, Workspace } from "./marketplace";
import { roundScaled } from "./ratio";
import { formatShare } from "./format";

const row = (
  clientId: string,
  month: number,
  values: [number, number, number],
  throughDay?: number,
  year = 2026,
): MarketRecord => ({
  clientId,
  marketplaceId: `${clientId}-a`,
  year,
  month,
  pairsSold: values[0],
  revenueCents: values[1],
  adsSpendCents: values[2],
  ...(throughDay === undefined ? {} : { throughDay }),
});
const base = (records: MarketRecord[]): Workspace => ({
  schemaVersion: 4,
  clients: [
    { id: "um", name: "Um" },
    { id: "dois", name: "Dois" },
  ],
  marketplaces: ["um", "dois"].map(clientId => ({
    id: `${clientId}-a`,
    clientId,
    name: "A",
    kind: "marketplace" as const,
  })),
  records,
  limits: {},
  dailyRecords: [],
});
const DEC = { year: 2026, month: 12 };
const NOV = { year: 2026, month: 11 };

describe("Ads em % do faturamento", () => {
  it("é gasto em Ads ÷ faturamento, com uma casa", () => {
    expect(formatShare(adsShare(row("um", 12, [10, 12_498_833, 137_032])))).toBe("1,1%");
    expect(formatShare(adsShare(row("um", 12, [10, 100_000, 0])))).toBe("0,0%");
  });

  it("sem faturamento não existe percentual", () => {
    expect(formatShare(adsShare(row("um", 12, [0, 0, 5000])))).toBe("—");
    expect(formatShare(adsShare(null))).toBe("—");
  });
});

describe("tela inicial", () => {
  it("traz todos os clientes na ordem da base, mesmo sem lançamento no mês", () => {
    const [one, two] = clientOverviews(
      base([row("um", 11, [300, 300_000, 3000]), row("um", 12, [130, 130_000, 2600], 13)]),
      DEC,
      TODAY,
    );
    expect(one!.client.id).toBe("um");
    // Novembro proporcional a 13 dias: 130 pares e R$ 1.300,00 — estável.
    expect(one!.view.variations?.revenue).toEqual({ available: true, tenthsOfPercent: 0n });
    expect([formatShare(one!.share), formatShare(one!.previousShare)]).toEqual(["2,0%", "1,0%"]);
    expect(two!.client.id).toBe("dois");
    expect(two!.view.record).toBeNull();
    expect(formatShare(two!.share)).toBe("—");
  });

  it("mostra os seis meses até o escolhido e marca o que ainda é parcial", () => {
    const [one] = clientOverviews(
      base([row("um", 7, [1, 700, 0]), row("um", 11, [1, 1100, 0], 29), row("um", 12, [1, 1200, 0], 13)]),
      DEC,
      TODAY,
    );
    expect(one!.months.map(m => [m.period.month, m.revenueCents, m.partial])).toEqual([
      [7, 700, false],
      [8, null, false],
      [9, null, false],
      [10, null, false],
      [11, 1100, true],
      [12, 1200, true],
    ]);
  });

  it("os totais somam os clientes e as razões usam os totais, não médias", () => {
    const totals = homeTotals(
      clientOverviews(
        base([row("um", 12, [100, 100_000, 10_000], 13), row("dois", 12, [300, 900_000, 10_000], 13)]),
        DEC,
        TODAY,
      ),
    )!;
    expect([totals.pairsSold, totals.revenueCents, totals.adsSpendCents]).toEqual([400, 1_000_000, 20_000]);
    expect(formatShare(adsShare(totals))).toBe("2,0%");
  });

  it("sem nenhum lançamento no mês não inventa total zero", () => {
    expect(homeTotals(clientOverviews(base([]), DEC, TODAY))).toBeNull();
  });

  it("bate com a soma dos lançamentos da base inventada", () => {
    const data = sampleBase();
    const totals = homeTotals(clientOverviews(data, DEC, TODAY))!;
    const sum = data.records.filter(r => r.year === 2026 && r.month === 12).reduce((s, r) => s + r.revenueCents, 0);
    expect(totals.revenueCents).toBe(sum);
    const share = adsShare(totals);
    expect(roundScaled(share!, 3)).toBe(BigInt(Math.round((totals.adsSpendCents / sum) * 1000)));
  });
});

describe("aviso sobre a data dos totais", () => {
  const note = (records: MarketRecord[], period = DEC) =>
    totalsNote(clientOverviews(base(records), period, TODAY), period);
  it("diz até que dia valem, quando é o mesmo em todos", () => {
    expect(note([row("um", 12, [1, 1, 1], 13), row("dois", 12, [1, 1, 1], 13)])).toBe("Totais até 13/12.");
  });
  it("avisa quando as datas são diferentes", () => {
    expect(note([row("um", 12, [1, 1, 1], 13), row("dois", 12, [1, 1, 1], 7)])).toBe(
      "Cada cliente está salvo até um dia diferente. A data aparece em cada um.",
    );
  });
  it("mês encerrado e completo", () => {
    expect(note([row("um", 11, [1, 1, 1]), row("dois", 11, [1, 1, 1])], NOV)).toBe("Mês completo.");
  });
  it("conta quem ficou sem lançamento", () => {
    expect(note([row("um", 12, [1, 1, 1], 13)])).toBe("Totais até 13/12. 1 cliente sem lançamento neste mês.");
    expect(note([])).toBe("Nenhum cliente tem lançamento neste mês.");
  });
});

describe("mês em que a tela abre", () => {
  it("abre no mês atual, ou no último lançado quando ele ainda está vazio", () => {
    expect(homePeriod([row("um", 11, [1, 1, 1]), row("um", 12, [1, 1, 1])], TODAY)).toEqual(DEC);
    expect(homePeriod([row("um", 11, [1, 1, 1])], TODAY)).toEqual(NOV);
    expect(homePeriod([], TODAY)).toEqual(DEC);
  });
});
