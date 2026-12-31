import { describe, expect, it } from "vitest";
import { lastClosedMonth, previousStoreRange, storeRange } from "./consolidated";
import type { MarketRecord } from "./marketplace";
import { describeWindow, monthlyAverage } from "./monthWindow";
import { periodKey } from "./period";
import { ratio } from "./ratio";

const today = { year: 2026, month: 12, day: 30 };
const december = { year: 2026, month: 12 };
const keys = (range: ReturnType<typeof storeRange>) => (range.kind === "months" ? range.months.map(periodKey) : []);
const record = (year: number, month: number, extra: Partial<MarketRecord> = {}): MarketRecord => ({
  year,
  month,
  clientId: "a",
  marketplaceId: "s",
  pairsSold: 100,
  revenueCents: 1_000_000,
  adsSpendCents: 50_000,
  ...extra,
});

describe("janelas de meses fechados", () => {
  it("o último mês fechado é o mês de calendário anterior ao de hoje", () => {
    expect(lastClosedMonth(today)).toEqual({ year: 2026, month: 11 });
    expect(lastClosedMonth({ year: 2027, month: 1, day: 1 })).toEqual({ year: 2026, month: 12 });
  });

  it("3, 6 e 12 meses fechados terminam no último mês encerrado", () => {
    expect(keys(storeRange("three", december, today, [], true))).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(keys(storeRange("six", december, today, [], true))).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
    ]);
    const twelve = keys(storeRange("twelve", december, today, [], true));
    expect(twelve).toHaveLength(12);
    expect([twelve[0], twelve.at(-1)]).toEqual(["2025-12", "2026-11"]);
  });

  it("sem a opção de meses fechados, a janela inclui o mês em andamento", () => {
    expect(keys(storeRange("three", december, today, [], false))).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(keys(storeRange("twelve", december, today))).toHaveLength(12);
  });

  it("um mês escolhido já encerrado continua sendo o fim da janela", () => {
    expect(keys(storeRange("three", { year: 2026, month: 5 }, today, [], true))).toEqual([
      "2026-03",
      "2026-04",
      "2026-05",
    ]);
  });

  it("o período anterior são os N meses imediatamente antes", () => {
    const before = previousStoreRange(storeRange("three", december, today, [], true));
    expect(keys(before)).toEqual(["2026-06", "2026-07", "2026-08"]);
  });
});

describe("descrição da janela", () => {
  it("conta os meses com lançamento e não aponta mês em andamento na janela fechada", () => {
    const range = storeRange("six", december, today, [], true);
    const info = describeWindow(
      range,
      [record(2026, 8), record(2026, 9), record(2026, 10), record(2026, 11), record(2026, 12)],
      today,
    );
    expect(info).toMatchObject({ size: 6, launched: 4, inProgress: null, shortCut: [] });
  });

  it("aponta o mês em andamento quando ele entra na janela", () => {
    const range = storeRange("three", december, today, [], false);
    expect(describeWindow(range, [record(2026, 12)], today).inProgress).toEqual(december);
  });

  it("avisa do mês fechado lançado só até um dia, com o menor corte entre as lojas", () => {
    const range = storeRange("three", december, today, [], true);
    const info = describeWindow(
      range,
      [
        record(2026, 11, { throughDay: 21 }),
        record(2026, 11, { marketplaceId: "t", throughDay: 25 }),
        record(2026, 10),
      ],
      today,
    );
    expect(info.shortCut).toEqual([{ period: { year: 2026, month: 11 }, day: 21 }]);
  });
});

describe("média por mês", () => {
  it("divide os totais pelos meses fechados que têm lançamento", () => {
    const range = storeRange("six", december, today, [], true);
    const average = monthlyAverage(
      [
        record(2026, 9),
        record(2026, 10, { revenueCents: 2_000_000 }),
        record(2026, 11, { marketplaceId: "t" }),
        record(2026, 11),
      ],
      range,
      today,
    );
    expect(average).toEqual({
      months: 3,
      skippedInProgress: false,
      pairs: ratio(400, 3),
      revenue: ratio(5_000_000, 3),
      ads: ratio(200_000, 3),
    });
  });

  it("deixa o mês em andamento fora da conta e avisa", () => {
    const range = storeRange("three", december, today, [], false);
    const average = monthlyAverage(
      [record(2026, 10), record(2026, 11), record(2026, 12, { revenueCents: 10 })],
      range,
      today,
    );
    expect(average).toMatchObject({ months: 2, skippedInProgress: true, revenue: ratio(2_000_000, 2) });
  });

  it("não existe para um mês só, para dias nem sem mês fechado lançado", () => {
    expect(monthlyAverage([record(2026, 11)], storeRange("month", { year: 2026, month: 11 }, today), today)).toBeNull();
    expect(monthlyAverage([record(2026, 11)], storeRange("days", december, today), today)).toBeNull();
    expect(monthlyAverage([record(2026, 12)], storeRange("three", december, today, [], false), today)).toBeNull();
  });
});
