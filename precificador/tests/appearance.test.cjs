const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../src/js/appearance.js");
const A = globalThis.PricingAppearance;

test("dentro do sistema, o tema vem da barra global", () => {
  assert.equal(A.hostTheme({ theme: () => "light" }), "light");
  assert.equal(A.hostTheme({ theme: () => "dark" }), "dark");
});

test("sozinho no navegador, ou com resposta estranha, o Precificador usa a própria escolha", () => {
  assert.equal(A.hostTheme(null), null);
  assert.equal(A.hostTheme({}), null);
  assert.equal(A.hostTheme({ theme: () => "azul" }), null);
  assert.equal(
    A.hostTheme({
      theme: () => {
        throw new Error("fora do ar");
      },
    }),
    null,
  );
});
