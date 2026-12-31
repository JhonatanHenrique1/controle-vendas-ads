import { MAX_CENTS, MAX_PAIRS } from "./record";

/**
 * Leitura dos campos digitados ou colados. Exibição e digitação são separadas: aqui se aceita o
 * formato brasileiro, e o ponto decimal de planilha só quando não existe outra leitura possível.
 * Na dúvida o texto é recusado: um valor lido errado é pior do que pedir para digitar de novo.
 */
export type InputErrorCode = "empty" | "negative" | "format" | "fraction" | "several" | "tooManyDecimals" | "tooLarge";

export type ParseResult =
  { readonly ok: true; readonly value: number } | { readonly ok: false; readonly error: InputErrorCode };

const MAX_INTEGER_DIGITS = 12;
// "81250", "81.250" ou "81 250" (grupos de três dígitos). Um número agrupado
// nunca começa com zero: "0.500" é rejeitado em vez de virar 500.
const INTEGER_PART = String.raw`(\d+|[1-9]\d{0,2}(?:(?:\.\d{3})+|(?:[ \u00a0\u2009\u202f]\d{3})+))`;
const MONEY_PATTERN = new RegExp(`^${INTEGER_PART}(?:,(\\d+))?$`);
// "81250.50" ou "81,250.50". Com menos de quatro dígitos antes do ponto ("81.25") pode ser um
// "81.250" digitado pela metade, por isso continua recusado.
const SPREADSHEET_MONEY = /^([1-9]\d{3,}|[1-9]\d{0,2}(?:,\d{3})+)\.(\d{1,2})$/;
const INTEGER_PATTERN = new RegExp(`^${INTEGER_PART}$`);
const DECIMAL_LIKE = /^\d[\d.]*[.,]\d+$/;

function fail(error: InputErrorCode): ParseResult {
  return { ok: false, error };
}

// Espaço nas pontas ou junto de sinais não muda a leitura. O que separa dois dígitos fica no texto:
// só um espaço simples com grupos de três é milhar; tabulação e o resto são dois números colados.
const LOOSE_SPACES = /(?<![\s\d])\s+|\s+(?![\s\d])/g;
const normalize = (text: string): string => text.replace(LOOSE_SPACES, "");

function digitsToNumber(integerText: string): number | null {
  const digits = integerText.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return digits.length > MAX_INTEGER_DIGITS ? null : Number(digits);
}

/** "81.250,00", "81250,00", "81250", "R$ 81.250,00" ou "81250.00" → 8125000 centavos. */
export function parseMoneyInput(text: string): ParseResult {
  const value = normalize(text).replace(/^(-?)(?:R\$|BRL)/i, "$1");
  if (value === "") return fail("empty");
  if (value.startsWith("-")) return fail("negative");
  const match = MONEY_PATTERN.exec(value) ?? SPREADSHEET_MONEY.exec(value);
  if (!match) return fail(/\s/.test(value) ? "several" : "format");
  const reais = digitsToNumber(match[1] ?? "");
  if (reais === null) return fail("tooLarge");
  const fraction = match[2] ?? "";
  if (fraction.length > 2) return fail("tooManyDecimals");
  const cents = reais * 100 + Number(fraction.padEnd(2, "0"));
  return cents > MAX_CENTS ? fail("tooLarge") : { ok: true, value: cents };
}

/** "1.250" ou "1250" → 1250. Frações são rejeitadas, nunca arredondadas. */
export function parsePairsInput(text: string): ParseResult {
  const value = normalize(text);
  if (value === "") return fail("empty");
  if (value.startsWith("-")) return fail("negative");
  const match = INTEGER_PATTERN.exec(value);
  if (!match) return fail(/\s/.test(value) ? "several" : DECIMAL_LIKE.test(value) ? "fraction" : "format");
  const pairs = digitsToNumber(match[1] ?? "");
  if (pairs === null || pairs > MAX_PAIRS) return fail("tooLarge");
  return { ok: true, value: pairs };
}

export type FieldName = "pairs" | "revenue" | "ads";

const EMPTY_MESSAGES: Readonly<Record<FieldName, string>> = {
  pairs: "Informe o total de pares. Digite 0 se não houve vendas.",
  revenue: "Informe o faturamento. Digite 0 se não houve vendas.",
  ads: "Informe o gasto em Ads. Digite 0 se não houve investimento.",
};

export function inputErrorMessage(field: FieldName, error: InputErrorCode): string {
  switch (error) {
    case "empty":
      return EMPTY_MESSAGES[field];
    case "negative":
      return field === "pairs" ? "O total de pares não pode ser negativo." : "O valor não pode ser negativo.";
    case "fraction":
      return "Informe um número inteiro de pares, sem casas decimais. Para milhar, use 1.500 ou 1500.";
    case "several":
      return "Há mais de um número neste campo. Deixe só um valor.";
    case "tooManyDecimals":
      return "Use no máximo duas casas decimais (centavos).";
    case "tooLarge":
      return "Valor alto demais para registrar.";
    case "format":
      return field === "pairs"
        ? "Use apenas números, como 1250 ou 1.250."
        : "Use vírgula para os centavos, como 81.250,00, ou só números, como 81250.";
  }
}
