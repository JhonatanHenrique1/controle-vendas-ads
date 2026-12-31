import { expect, it } from "vitest";
import { exportWorkspace, importRefusal, parseWorkspace, emptyWorkspace } from "./workspaceFormat";

const PICK = "Escolha um backup .json exportado em Vendas e Ads. Nenhum dado foi alterado.";
/** A mensagem que Importar backup mostra para um arquivo recusado. */
const refusal = (raw: string) => {
  const parsed = parseWorkspace(raw);
  if (parsed.ok) throw new Error("o arquivo foi aceito");
  return importRefusal(raw, parsed.reason);
};

it("arquivo que nem é backup de Vendas e Ads recebe a orientação do que escolher", () => {
  expect(refusal("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n")).toBe(PICK); // PDF
  expect(refusal('{"clients": [')).toBe(PICK); // JSON cortado
  expect(refusal("pares;faturamento;ads\n10;100,00;5,00")).toBe(PICK); // planilha em texto
  expect(refusal("[]")).toBe(PICK); // JSON que não é uma base
  expect(refusal('"texto"')).toBe(PICK);
  // Backup do Precificador: é JSON, mas não tem nada de Vendas e Ads.
  expect(
    refusal(
      JSON.stringify({
        formato: "precificador-rapido",
        versao: 3,
        exportadoEm: "2026-12-28T15:00:00.000Z",
        dados: {},
        presets: {},
      }),
    ),
  ).toBe(PICK);
  expect(refusal("\ufeff" + JSON.stringify({ formato: "precificador-rapido", versao: 3 }))).toBe(PICK);
});

it("backup de Vendas e Ads com problema mantém o motivo específico", () => {
  expect(refusal(JSON.stringify({ app: "outro-programa", schemaVersion: 6 }))).toBe(
    "O arquivo não pertence ao Controle de Vendas & Ads.",
  );
  expect(refusal(JSON.stringify({ ...emptyWorkspace(), schemaVersion: 99 }))).toMatch(
    /^Os dados foram gravados por uma versão mais nova deste controle \(formato 99\)/,
  );
  expect(refusal(JSON.stringify({ ...emptyWorkspace(), clients: "x" }))).toBe(
    "Clientes, marketplaces, lançamentos ou limites estão ausentes ou inválidos.",
  );
  expect(refusal(JSON.stringify({ ...emptyWorkspace(), clients: [{ id: "a", name: "" }] }))).toBe(
    "Cliente inválido ou duplicado.",
  );
  expect(refusal(JSON.stringify({ app: "controle-vendas-ads", clients: [] }))).toBe(
    "Versão de dados desconhecida. O conteúdo foi preservado.",
  );
  // Base de Vendas e Ads sem as marcas do backup (arquivo antigo ou editado à mão): o motivo continua específico.
  expect(refusal(JSON.stringify({ clients: [], marketplaces: [], records: [] }))).toBe(
    "Versão de dados desconhecida. O conteúdo foi preservado.",
  );
});

it("um backup exportado continua sendo aceito", () => {
  expect(parseWorkspace(exportWorkspace(emptyWorkspace())).ok).toBe(true);
});
