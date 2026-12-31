import { describe, expect, it } from "vitest";
import { sampleBase } from "../testing/sampleBase";
import { reviewMonthlyPdfs } from "./batchPdf";
import { readPdfComments, writePdfComments } from "./pdfComments";

describe("revisão do lote de PDFs", () => {
  it("distingue clientes sem lançamento, meses completos e cortes parciais", () => {
    const base = sampleBase();
    const period = { year: 2026, month: 10 };
    const today = { year: 2026, month: 12, day: 18 };
    const [a, b] = base.clients;
    const [ma, mb] = [a, b].map(c => base.marketplaces.find(m => m.clientId === c!.id)!);
    base.clients.push({ id: "sem-dados", name: "Sem dados" });
    base.records = [ma!, mb!].map((m, i) => ({
      ...period,
      marketplaceId: m.id,
      clientId: m.clientId,
      pairsSold: 2,
      revenueCents: 1000,
      adsSpendCents: 300,
      throughDay: i === 0 ? 31 : 18,
    }));
    const result = reviewMonthlyPdfs(base, period, today);
    expect(result.find(row => row.client.id === a!.id)?.status).toBe("complete");
    expect(result.find(row => row.client.id === b!.id)?.status).toBe("partial");
    expect(result.find(row => row.client.id === "sem-dados")?.status).toBe("empty");
  });
});

it("guarda modelos editáveis localmente e mantém lista vazia quando removidos", () => {
  let raw: string | null = null;
  const storage = {
    getItem: () => raw,
    setItem: (_: string, value: string) => {
      raw = value;
    },
  };
  expect(readPdfComments(storage)).toHaveLength(3);
  expect(writePdfComments(storage, [{ name: "Teste", text: "Comentário revisado" }])).toBe(true);
  expect(readPdfComments(storage)).toEqual([{ name: "Teste", text: "Comentário revisado" }]);
  writePdfComments(storage, []);
  expect(readPdfComments(storage)).toEqual([]);
  expect(
    writePdfComments(
      {
        setItem: () => {
          throw Error("indisponível");
        },
      },
      [],
    ),
  ).toBe(false);
});
