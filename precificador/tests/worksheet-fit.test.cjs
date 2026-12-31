const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../src/js/domain.js");
require("../src/js/kit.js");
const W = require("../src/js/worksheet-rules.js");
const Screen = require("../src/js/worksheet.js");

// Larguras do worksheet.css: colunas do meio com 127 px e Lucro + Margem fixos somando 254 px.
const FIXED = 254,
  COLUMN = 127,
  NARROWEST = 112;
const fit = (width, reserve, product = 265, count = 14) => Screen.fitColumns({ width, reserve, product, count });

test("em 1.000 px a comissão cabe inteira entre Produto e Lucro, com ou sem barra vertical", () => {
  // Planilha de 966 px sem barra à vista (15 px ficam reservados para ela) e 951 px com a barra.
  assert.deepEqual(fit(966, 15, 220), { loose: false, shown: 4, column: 119, product: 236 });
  assert.deepEqual(fit(951, 0, 220), { loose: false, shown: 4, column: 119, product: 221 });
  // Antes: 966 - 220 - 254 = 492 px livres para colunas de 127 px, ou 3,87 colunas.
  assert.equal((966 - 220 - FIXED) / COLUMN > 3 && (966 - 220 - FIXED) % COLUMN !== 0, true);
});

test("com a barra da página e a da planilha (15 px cada), 1.000 px ainda mostram quatro colunas", () => {
  // 966 - 15 da barra da página = 951 px; a comissão (coluna E) continua à vista no início da rolagem.
  assert.deepEqual(fit(951, 15, 220), { loose: false, shown: 4, column: 115, product: 237 });
  assert.deepEqual(fit(936, 0, 220), { loose: false, shown: 4, column: 115, product: 222 });
});

test("em 1.280 e 1.550 px sobra só o que não chega a uma coluna, e vai para o Produto", () => {
  assert.deepEqual(fit(1246, 15), { loose: false, shown: 6, column: 118, product: 284 });
  assert.deepEqual(fit(1516, 15), { loose: false, shown: 8, column: 122, product: 286 });
  // TikTok Shop Live tem 13 colunas no meio: o resultado é o mesmo enquanto nem todas cabem.
  assert.deepEqual(fit(1516, 15, 265, 13), fit(1516, 15, 265, 14));
});

test("a faixa livre é sempre um número inteiro de colunas, em qualquer largura", () => {
  for (const product of [220, 265])
    for (const count of [13, 14])
      for (const reserve of [0, 12, 15, 17]) {
        for (let width = 560; width <= 2700; width++) {
          const result = fit(width, reserve, product, count);
          if (!result || result.loose) continue;
          const where = JSON.stringify({ width, reserve, product, count, result });
          assert.equal(width - result.product - FIXED, result.shown * result.column, where);
          assert.ok(result.column >= NARROWEST && result.column <= COLUMN, where);
          assert.ok(result.shown >= 1 && result.shown <= count, where);
          // O Produto nunca fica mais estreito que o desenho, e a sobra é menor que mais uma coluna.
          assert.ok(result.product >= product && result.product < product + NARROWEST + reserve + result.shown, where);
        }
      }
});

test("a barra vertical não muda as colunas nem alarga o Produto", () => {
  for (const product of [220, 265])
    for (const bar of [12, 15, 17]) {
      for (let width = 600; width <= 2700; width++) {
        const without = fit(width, bar, product),
          withBar = fit(width - bar, 0, product);
        const where = JSON.stringify({ width, bar, product, without, withBar });
        assert.equal(without === null, withBar === null, where);
        if (!without) continue;
        assert.equal(without.loose, withBar.loose, where);
        if (without.loose) continue;
        assert.equal(withBar.shown, without.shown, where);
        assert.equal(withBar.column, without.column, where);
        assert.equal(withBar.product, without.product - bar, where);
      }
    }
});

test("sem lugar para uma coluna inteira, Lucro e Margem deixam de ficar fixos", () => {
  // Janela de 1.000 px com zoom de 150%: ainda cabe uma coluna.
  assert.deepEqual(fit(633, 15, 220), { loose: false, shown: 1, column: 127, product: 252 });
  // 220 + 254 + 112 + 15 = 601 é o limite.
  assert.deepEqual(fit(601, 15, 220), { loose: false, shown: 1, column: 112, product: 235 });
  assert.deepEqual(fit(600, 15, 220), { loose: true });
  assert.deepEqual(fit(506, 15, 220), { loose: true });
  assert.deepEqual(fit(300, 0, 220), { loose: true });
});

test("quando todas as colunas cabem, ou sem medida, nada é ajustado", () => {
  // 265 + 14 x 127 + 254 = 2.297 px, mais a reserva da barra.
  assert.equal(fit(2312, 15), null);
  assert.deepEqual(fit(2311, 15), { loose: false, shown: 14, column: 126, product: 293 });
  assert.equal(fit(2300, 0), null);
  // Com 13 colunas (TikTok Shop Live) o limite é 127 px menor.
  assert.equal(fit(2185, 15, 265, 13), null);
  assert.deepEqual(fit(2184, 15, 265, 13), { loose: false, shown: 13, column: 126, product: 292 });
  for (const width of [undefined, null, NaN, 0, -5, "966"])
    assert.equal(Screen.fitColumns({ width, reserve: 15, product: 220, count: 14 }), null, String(width));
  assert.equal(Screen.fitColumns({ width: 966, reserve: 15, product: NaN, count: 14 }), null);
  assert.equal(Screen.fitColumns({ width: 966, reserve: 15, product: 220, count: 0 }), null);
});

test("ao fim da rolagem, a grade para no começo da coluna mais próxima", () => {
  // Colunas de 115 px, dez escondidas: a rolagem vai de 0 a 1.150 px.
  const stop = left => Screen.alignedScroll(left, 115, 1150);
  assert.deepEqual([0, 40, 57, 58, 100, 115, 160, 173, 805].map(stop), [0, 0, 0, 115, 115, 115, 115, 230, 805]);
  // No fim da rolagem não passa do limite.
  assert.deepEqual([1100, 1149.6, 1150].map(stop), [1150, 1150, 1150]);
  // Posições já alinhadas, com a folga de arredondamento do zoom, ficam como estão.
  assert.equal(Screen.alignedScroll(114.8, 115, 1150), 115);
  assert.equal(Screen.alignedScroll(345.2, 115, 1150), 345);
});

test("sem largura de coluna válida, a rolagem não é alterada", () => {
  for (const column of [0, -5, NaN, undefined, null, "115"])
    assert.equal(Screen.alignedScroll(160, column, 1150), 160, String(column));
  assert.equal(Screen.alignedScroll(NaN, 115, 1150), 0);
  assert.equal(Screen.alignedScroll(160, 115, NaN), 115);
});
