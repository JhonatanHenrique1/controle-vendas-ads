import { describe, expect, it } from "vitest";
import type { MarketRecord, Workspace } from "./marketplace";
import { listPendencies } from "./pendencies";

const base = (records: MarketRecord[]): Workspace => ({
  schemaVersion: 4,
  clients: [
    { id: "um", name: "Um" },
    { id: "dois", name: "Dois" },
  ],
  marketplaces: ["um", "dois"].flatMap(clientId => [
    { id: `${clientId}-antigo`, clientId, name: "Não separado", kind: "legacy" as const },
    { id: `${clientId}-a`, clientId, name: "A", kind: "marketplace" as const },
    { id: `${clientId}-b`, clientId, name: "B", kind: "marketplace" as const },
  ]),
  records,
  limits: {},
  dailyRecords: [],
});
const row = (
  marketplaceId: string,
  year: number,
  month: number,
  throughDay?: number,
  pairsSold = 10,
): MarketRecord => ({
  clientId: marketplaceId.split("-")[0]!,
  marketplaceId,
  year,
  month,
  pairsSold,
  revenueCents: pairsSold * 5000,
  adsSpendCents: 0,
  ...(throughDay === undefined ? {} : { throughDay }),
});
const on = (day: number, month = 12) => ({ year: 2026, month, day });
/** "cliente mês tipo dia canais", uma linha por pendência. */
const list = (records: MarketRecord[], today = on(14)) =>
  listPendencies(base(records), today).map(
    p =>
      `${p.client.id} ${p.period.month}/${p.period.year} ${p.kind} ${p.throughDay ?? "-"} ${p.markets.map(m => m.id.split("-")[1]).join("+")}`,
  );

describe("pendências de lançamento", () => {
  it("nada a fazer quando tudo está salvo até ontem", () => {
    expect(list([row("um-a", 2026, 11), row("um-a", 2026, 12, 13)])).toEqual([]);
  });

  it("avisa do canal que vendeu no mês anterior e não tem lançamento neste mês", () => {
    expect(list([row("um-a", 2026, 11), row("um-b", 2026, 11), row("um-a", 2026, 12, 13)])).toEqual([
      "um 12/2026 missing - b",
    ]);
  });

  it("não cobra canal que fechou o mês anterior zerado nem canal que nunca vendeu", () => {
    expect(list([row("um-a", 2026, 11, undefined, 0)])).toEqual([]);
  });

  it("canal lançado com zero sai da lista e não volta como parado nem como mês incompleto", () => {
    expect(list([row("um-a", 2026, 10), row("um-a", 2026, 11, 20, 0)])).toEqual([]);
    expect(list([row("um-a", 2026, 11), row("um-a", 2026, 12, 5, 0)])).toEqual([]);
  });

  it("mês atual só é cobrado com 3 dias ou mais de atraso", () => {
    expect(list([row("um-a", 2026, 12, 11)])).toEqual([]);
    expect(list([row("um-a", 2026, 12, 10)])).toEqual(["um 12/2026 behind 10 a"]);
  });

  it("no começo do mês ainda não cobra o lançamento do mês", () => {
    expect(list([row("um-a", 2026, 11)], on(3))).toEqual([]);
    expect(list([row("um-a", 2026, 11)], on(4))).toEqual(["um 12/2026 missing - a"]);
  });

  it("no começo do mês cobra o canal que ficou sem lançamento no mês que acabou", () => {
    expect(list([row("um-a", 2026, 10), row("um-b", 2026, 10), row("um-a", 2026, 11)], on(1))).toEqual([
      "um 11/2026 missing - b",
    ]);
  });

  it("avisa do mês encerrado salvo sem os últimos dias, neste ano e no anterior", () => {
    expect(
      list([row("um-a", 2026, 11, 29), row("um-a", 2026, 12, 13), row("um-a", 2025, 1, 20), row("um-a", 2024, 12, 20)]),
    ).toEqual(["um 11/2026 unclosed 29 a", "um 1/2025 unclosed 20 a"]);
  });

  it("junta os canais com a mesma data e separa os de datas diferentes", () => {
    expect(list([row("um-a", 2026, 12, 7), row("um-b", 2026, 12, 7)])).toEqual(["um 12/2026 behind 7 a+b"]);
    expect(list([row("um-a", 2026, 12, 7), row("um-b", 2026, 12, 5)])).toEqual([
      "um 12/2026 behind 5 b",
      "um 12/2026 behind 7 a",
    ]);
  });

  it("segue a ordem dos clientes e, em cada um, do mês mais novo para o mais antigo", () => {
    expect(
      list([row("dois-a", 2026, 12, 7), row("um-a", 2026, 12, 13), row("um-a", 2026, 10, 30), row("um-b", 2026, 11)]),
    ).toEqual([
      "um 12/2026 missing - b",
      "um 11/2026 missing - a",
      "um 10/2026 unclosed 30 a",
      "dois 12/2026 behind 7 a",
    ]);
  });

  it("lançamentos anteriores só são cobrados quando o cliente não tem nada no mês", () => {
    expect(list([row("um-antigo", 2026, 11), row("um-a", 2026, 12, 13)])).toEqual([]);
    expect(list([row("um-antigo", 2026, 11)])).toEqual(["um 12/2026 missing - antigo"]);
  });

  it("em janeiro compara com dezembro do ano anterior", () => {
    expect(list([row("um-a", 2025, 12)], { year: 2026, month: 1, day: 10 })).toEqual(["um 1/2026 missing - a"]);
  });
});
