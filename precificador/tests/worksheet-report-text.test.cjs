const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../src/js/domain.js");
require("../src/js/kit.js");
const W = require("../src/js/worksheet-rules.js");

test("a linha de contexto do relatório concorda com a quantidade de produtos", () => {
  assert.equal(
    W.reportContext("Teste Alfa Calçados", "Shopee", "28/12/2026, 15:00:00", 1),
    "Teste Alfa Calçados · Shopee · 28/12/2026, 15:00:00 · 1 produto",
  );
  assert.equal(
    W.reportContext("Teste Alfa Calçados", "TikTok Shop Live", "28/12/2026, 15:00:00", 4),
    "Teste Alfa Calçados · TikTok Shop Live · 28/12/2026, 15:00:00 · 4 produtos",
  );
});

test("o rodapé do relatório interno escreve Ads como o resto da planilha", () => {
  assert.match(
    W.reportNote(false),
    /^¹ Retorno antes do afiliado, já sem o frete\. Lucro = retorno − afiliado − custo − Ads\. Margem = lucro ÷ base de cálculo\./,
  );
  assert.match(W.reportNote(true), /^¹ Retorno antes do afiliado\. Lucro = retorno − afiliado − custo − Ads\./);
  assert.doesNotMatch(W.reportNote(false) + W.reportNote(true), /\bads\b/);
});

test("coluna opcional sem valor em nenhuma linha sai do relatório e é avisada", () => {
  const headers = ["Custo", "Ads", "Frete", "Lucro total"];
  const rows = [
    ["R$ 50,00", "R$ 6,00", "R$ 0,00", "R$ 12,00"],
    ["R$ 40,00", "R$ 0,00", "R$ 0,00", "R$ 9,00"],
  ];
  const blank = [
    [false, false, true, false],
    [false, true, true, false],
  ];
  assert.deepEqual(W.reportColumns(headers, rows, blank), {
    headers: ["Custo", "Ads", "Lucro total"],
    rows: [
      ["R$ 50,00", "R$ 6,00", "R$ 12,00"],
      ["R$ 40,00", "R$ 0,00", "R$ 9,00"],
    ],
    hidden: ["Frete"],
  });
  assert.equal(W.reportHiddenNote(["Frete"]), " Coluna sem valor em nenhuma linha, fora da tabela: Frete.");
  assert.equal(
    W.reportHiddenNote(["Frete", "Afiliado %", "Afiliado R$"]),
    " Colunas sem valor em nenhuma linha, fora da tabela: Frete, Afiliado % e Afiliado R$.",
  );
  assert.equal(W.reportHiddenNote([]), "");
});

test("coluna com valor em pelo menos uma linha fica, mesmo com zeros nas outras", () => {
  const kept = W.reportColumns(["Ads"], [["R$ 0,00"], ["R$ 3,00"]], [[true], [false]]);
  assert.deepEqual(kept.headers, ["Ads"]);
  assert.deepEqual(kept.hidden, []);
});

test("valores do relatório não quebram no meio e usam algarismos alinhados", () => {
  const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "../src/worksheet.css"), "utf8");
  assert.match(css, /\.ws-pdf td \{[^}]*white-space: nowrap;[^}]*font-variant-numeric: tabular-nums;/);
  assert.match(css, /@page worksheet \{\s*size: A3 landscape;/);
});
