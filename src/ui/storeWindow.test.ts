import { describe, expect, it } from "vitest";
import { comparableStoreWindows, storeRange, type StoreRange } from "../domain/consolidated";
import type { MarketRecord, Workspace } from "../domain/marketplace";
import { describeWindow } from "../domain/monthWindow";
import { priorPeriodNote, storeScope, windowCaption } from "./storeWindow";

const today = { year: 2026, month: 12, day: 30 };
const december = { year: 2026, month: 12 };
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
const caption = (range: StoreRange, records: MarketRecord[]) =>
  windowCaption(range, describeWindow(range, records, today), today);
const months = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => record(2026, from + i));

describe("legenda da janela", () => {
  it("diz o intervalo e quantos meses fechados entram", () => {
    expect(caption(storeRange("three", december, today, [], true), months(9, 12))).toEqual({
      text: "Set/2026 a Nov/2026 · 3 meses fechados",
      warnings: [],
    });
  });

  it("avisa quando o mês em andamento está dentro", () => {
    expect(caption(storeRange("three", december, today, [], false), months(9, 12))).toEqual({
      text: "Out/2026 a Dez/2026 · 3 meses",
      warnings: ["Inclui Dez/2026, ainda em andamento."],
    });
  });

  it("com menos histórico que a janela, diz quantos meses estão disponíveis", () => {
    expect(caption(storeRange("six", december, today, [], true), months(10, 11))?.text).toBe(
      "Jun/2026 a Nov/2026 · 2 meses disponíveis de 6",
    );
    expect(caption(storeRange("twelve", december, today, [], true), months(11, 11))?.text).toBe(
      "Dez/2025 a Nov/2026 · 1 mês disponível de 12",
    );
    expect(caption(storeRange("three", december, today, [], true), [])?.text).toBe(
      "Set/2026 a Nov/2026 · sem lançamentos",
    );
  });

  it("aponta o mês fechado que foi lançado só até um dia", () => {
    const rows = [...months(9, 10), record(2026, 11, { throughDay: 21 })];
    expect(caption(storeRange("three", december, today, [], true), rows)?.warnings).toEqual([
      "Nov/2026 foi lançado só até o dia 21.",
    ]);
  });

  it("não existe para um mês nem para 30 dias", () => {
    expect(caption(storeRange("month", december, today), [])).toBeNull();
    expect(caption(storeRange("days", december, today), [])).toBeNull();
  });
});

describe("sem período anterior comparável", () => {
  const base = (records: MarketRecord[]): Workspace => ({
    schemaVersion: 4,
    limits: {},
    dailyRecords: [],
    records,
    clients: [{ id: "a", name: "A" }],
    marketplaces: [{ id: "s", clientId: "a", name: "Loja", kind: "marketplace" }],
  });
  const reason = (records: MarketRecord[]) => {
    const range = storeRange("three", december, today, [], true);
    return priorPeriodNote(range, comparableStoreWindows(base(records), new Set(["s"]), range, today));
  };

  it("diz que não há lançamento antes", () => {
    expect(reason(months(9, 11))).toBe(
      "Sem período anterior para comparar: não há lançamentos de Jun/2026 a Ago/2026.",
    );
  });

  it("diz quando o período anterior está incompleto", () => {
    expect(reason(months(8, 11))).toBe(
      "Sem variação: Jun/2026 a Ago/2026 tem 1 de 3 meses lançados, contra 3 de 3 no período escolhido. A comparação exige pelo menos 2 de 3 em cada lado.",
    );
  });

  it("com pelo menos metade dos meses, explica a comparação aproximada", () => {
    expect(reason(months(7, 11))).toBe(
      "≈ Variação pela média por mês lançado: Jun/2026 a Ago/2026 tem 2 de 3 meses, contra 3 de 3 no período escolhido.",
    );
  });

  it("fica em silêncio quando os dois períodos são comparáveis ou não há lançamento", () => {
    expect(reason(months(6, 11))).toBeNull();
    expect(reason([])).toBeNull();
  });
});

describe("cliente do filtro rápido", () => {
  const groups = [
    {
      id: "a",
      name: "A",
      stores: [
        { id: "a1", name: "Shopee" },
        { id: "a2", name: "TikTok" },
      ],
    },
    { id: "b", name: "B", stores: [{ id: "b1", name: "Shopee" }] },
  ];
  it("reconhece todos, um cliente inteiro e uma escolha avulsa", () => {
    expect(storeScope(groups, new Set(["a1", "a2", "b1"]))).toEqual({ kind: "all" });
    expect(storeScope(groups, new Set(["a1", "a2"]))).toEqual({ kind: "client", id: "a", name: "A" });
    expect(storeScope(groups, new Set(["a1"]))).toEqual({ kind: "custom" });
    expect(storeScope(groups, new Set())).toEqual({ kind: "custom" });
  });
});
