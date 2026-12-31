import { describe, expect, it } from "vitest";
import type { ClientBase, ClientRecord } from "../domain/client";
import { parseRecordsJson } from "./base";

const clients = [
  { id: "a", name: "Cliente A" },
  { id: "b", name: "Cliente B" },
];
const october: ClientRecord = {
  clientId: "a",
  year: 2026,
  month: 10,
  pairsSold: 1250,
  revenueCents: 8_125_000,
  adsSpendCents: 1_062_500,
};
const base: ClientBase = { clients, records: [october] };
const envelope = (value: ClientBase = base) => JSON.stringify({ schemaVersion: 2, ...value });

/** Formatos antigos (v1 e v2): hoje só são lidos, na migração e em backups antigos. */
describe("leitura dos formatos antigos", () => {
  it("v1 vira o cliente Minha operação", () => {
    const { clientId: _, ...record } = october;
    expect(parseRecordsJson(JSON.stringify({ schemaVersion: 1, records: [record] }))).toEqual({
      ok: true,
      clients: [{ id: "legacy-client", name: "Minha operação" }],
      records: [{ ...record, clientId: "legacy-client" }],
    });
  });

  it("v2 aceita o mesmo mês em clientes diferentes e ordena do mais recente", () => {
    const rows = [{ ...october, month: 9 }, october, { ...october, clientId: "b" }];
    const parsed = parseRecordsJson(envelope({ clients, records: rows }));
    expect(parsed.ok && parsed.records.map(r => [r.clientId, r.month])).toEqual([
      ["a", 10],
      ["b", 10],
      ["a", 9],
    ]);
  });

  it("descarta métricas e campos desconhecidos", () => {
    const extra = { clients: [{ ...clients[0]!, roas: 99 }], records: [{ ...october, roas: 9, avgPerDay: 50 }] };
    expect(parseRecordsJson(envelope(extra))).toEqual({ ok: true, clients: [clients[0]], records: [october] });
  });

  it.each([
    ["JSON quebrado", "{not json", "não é um JSON válido"],
    ["lista no lugar do objeto", JSON.stringify([october]), "formato esperado"],
    ["sem versão", JSON.stringify(base), "não informa a versão"],
    ["versão mais nova", JSON.stringify({ schemaVersion: 3, ...base }), "versão mais nova"],
    ["clientes ausentes", JSON.stringify({ schemaVersion: 2, records: [] }), "clientes está ausente"],
    ["cliente duplicado", envelope({ clients: [clients[0]!, clients[0]!], records: [] }), "mais de uma vez"],
    ["nome vazio", envelope({ clients: [{ id: "a", name: " " }], records: [] }), "dados inválidos"],
    ["registro órfão", envelope({ clients: [], records: [october] }), "cliente válido"],
    ["valor negativo", envelope({ clients, records: [{ ...october, pairsSold: -1 }] }), "valores inválidos"],
    ["centavos fracionados", envelope({ clients, records: [{ ...october, revenueCents: 1.5 }] }), "valores inválidos"],
    ["mês duplicado do mesmo cliente", envelope({ clients, records: [october, october] }), "mais de uma vez"],
  ])("recusa %s", (_case, content, message) => {
    const result = parseRecordsJson(content);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toContain(message);
  });
});
