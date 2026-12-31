import { describe, expect, it } from "vitest";
import { inputErrorMessage, parseMoneyInput, parsePairsInput } from "./input";

describe("valores monetários digitados", () => {
  it.each([
    ["81.250,00", 8_125_000],
    ["81250,00", 8_125_000],
    ["81250", 8_125_000],
    ["81.250", 8_125_000],
    ["R$ 81.250,00", 8_125_000],
    ["R$ 81.250,00", 8_125_000],
    ["  10.625,5 ", 1_062_550],
    ["0", 0],
    ["0,00", 0],
    ["1.234.567,89", 123_456_789],
    ["81 250,00", 8_125_000],
    ["1\u00a0234\u202f567,8", 123_456_780],
    ["81.250 ,00", 8_125_000],
    ["BRL 81.250,00", 8_125_000],
    ["brl81250", 8_125_000],
    // Colado de planilha com ponto decimal, só quando não há outra leitura.
    ["81250.00", 8_125_000],
    ["81250.5", 8_125_050],
    ["1234.56", 123_456],
    ["81,250.00", 8_125_000],
    ["1,234,567.89", 123_456_789],
    ["BRL 81,250.5", 8_125_050],
  ])("aceita %j", (text, cents) => {
    expect(parseMoneyInput(text)).toEqual({ ok: true, value: cents });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["-10", "negative"],
    ["R$ -10,00", "negative"],
    ["-R$ 10,00", "negative"],
    ["81.250,001", "tooManyDecimals"],
    ["abc", "format"],
    ["BRL", "empty"],
    ["BRL -10,00", "negative"],
    // Ponto que pode ser um milhar digitado pela metade.
    ["81.25", "format"],
    ["812.50", "format"],
    ["0.75", "format"],
    ["0081.25", "format"],
    ["81250.500", "format"],
    ["81.250.50", "format"],
    ["81,250", "tooManyDecimals"],
    ["1,234,567", "format"],
    ["8125,000.00", "format"],
    ["81,250.000", "format"],
    ["81250.00,5", "format"],
    // Duas células coladas no mesmo campo.
    ["120 35", "several"],
    ["120 35,50", "several"],
    ["81.250,0 5", "several"],
    ["1.250 300,00", "several"],
    ["1 250.300", "several"],
    ["81 250.00", "several"],
    ["120\t350", "several"],
    ["120  350", "several"],
    ["0 350", "several"],
    ["1.2345,00", "format"],
    ["1e3", "format"],
    ["0.750", "format"],
    ["012.345", "format"],
    ["9999999999999", "tooLarge"],
  ])("rejeita %j (%s)", (text, error) => {
    expect(parseMoneyInput(text)).toEqual({ ok: false, error });
  });
});

describe("pares digitados", () => {
  it.each([
    ["1.250", 1250],
    ["1250", 1250],
    ["0", 0],
    [" 42 ", 42],
    ["12 345", 12_345],
    ["1\u00a0234\u202f567", 1_234_567],
  ])("aceita %j", (text, pairs) => {
    expect(parsePairsInput(text)).toEqual({ ok: true, value: pairs });
  });

  it.each([
    ["", "empty"],
    ["-3", "negative"],
    ["1,5", "fraction"],
    ["1.5", "fraction"],
    ["10,0", "fraction"],
    ["0.500", "fraction"],
    ["abc", "format"],
    ["12a", "format"],
    ["BRL 12", "format"],
    ["1250.50", "fraction"],
    ["1,250", "fraction"],
    ["120 35", "several"],
    ["120\t35", "several"],
    ["120\t350", "several"],
    ["120\n350", "several"],
    ["120  350", "several"],
    ["1.250 300", "several"],
    ["1250 300", "several"],
  ])("rejeita %j (%s)", (text, error) => {
    expect(parsePairsInput(text)).toEqual({ ok: false, error });
  });
});

describe("explicação do que foi recusado", () => {
  it("diz como escrever os centavos e avisa quando há dois números", () => {
    expect(inputErrorMessage("revenue", "format")).toContain("vírgula para os centavos");
    for (const field of ["pairs", "revenue", "ads"] as const)
      expect(inputErrorMessage(field, "several")).toContain("mais de um número");
  });
});

/** Todas as formas aceitas de escrever um valor: o contrário da leitura, montado sem usar o leitor. */
function writings(value: number, decimals: boolean): Set<string> {
  const integer = String(decimals ? Math.floor(value / 100) : value),
    cents = String(value % 100).padStart(2, "0");
  const grouped = (mark: string) => integer.replace(/\B(?=(\d{3})+$)/g, mark);
  const endings = (mark: string) => [...(cents.endsWith("0") ? [mark + cents[0]] : []), mark + cents];
  const brazilian = [integer, grouped("."), grouped(" ")];
  if (!decimals) return new Set(brazilian);
  const pasted = integer.length >= 4 ? [integer, grouped(",")] : [];
  return new Set([
    ...brazilian.flatMap(text => [...(cents === "00" ? [text] : []), ...endings(",").map(end => text + end)]),
    ...pasted.flatMap(text => endings(".").map(end => text + end)),
  ]);
}

describe("nenhum valor é lido errado", () => {
  it("todo valor, em qualquer forma aceita, volta exatamente igual", () => {
    // Sequência fixa: o teste percorre sempre os mesmos valores.
    let seed = 20261214;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let round = 0; round < 4000; round++) {
      const value = ((next() % 1e7) * 1e7 + (next() % 1e7)) % 10 ** (1 + (round % 14));
      for (const text of writings(value, true))
        for (const prefix of ["", "R$ ", "BRL "]) {
          expect(parseMoneyInput(prefix + text), prefix + text).toEqual({ ok: true, value });
        }
      const pairs = Math.floor(value / 100);
      for (const text of writings(pairs, false))
        expect(parsePairsInput(text), text).toEqual({ ok: true, value: pairs });
    }
  });

  it("todo texto curto aceito é uma das formas de escrever o valor lido", () => {
    const wrong: string[] = [];
    const check = (text: string) => {
      const shown = text
        .trim()
        .replace(/^0+(?=\d)/, "")
        .replace(/\s*([.,])\s*/g, "$1");
      const money = parseMoneyInput(text),
        pairs = parsePairsInput(text);
      if (money.ok && !writings(money.value, true).has(shown)) wrong.push(`${text} → ${money.value} centavos`);
      if (pairs.ok && !writings(pairs.value, false).has(shown)) wrong.push(`${text} → ${pairs.value} pares`);
      if (text.length < 7) for (const symbol of "05., \t") check(text + symbol);
    };
    check("");
    expect(wrong).toEqual([]);
  });

  it("duas células coladas nunca viram um número só", () => {
    for (const first of ["1", "12", "120", "1.250", "81.250,00", "81250.50"])
      for (const second of ["3", "35", "350", "1.250", "300,00"]) {
        expect(parseMoneyInput(`${first}\t${second}`)).toEqual({ ok: false, error: "several" });
        expect(parsePairsInput(`${first}\t${second}`).ok).toBe(false);
      }
  });
});
