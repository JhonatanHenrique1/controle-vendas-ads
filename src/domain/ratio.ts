/**
 * Fração exata `num / den`, com `den > 0`.
 * Os indicadores são guardados assim para que nenhum erro de ponto flutuante
 * chegue à tela: o único arredondamento acontece na exibição.
 */
export type Ratio = { readonly num: bigint; readonly den: bigint };

export function ratio(num: number | bigint, den: number | bigint = 1): Ratio {
  const n = BigInt(num);
  const d = BigInt(den);
  if (d === 0n) throw new RangeError("Denominador zero");
  return d < 0n ? { num: -n, den: -d } : { num: n, den: d };
}

/**
 * Arredonda `num / den × 10^digits` para inteiro, com a metade para longe do zero
 * (o modo `halfExpand`, padrão do Intl.NumberFormat). Ex.: 6,25 com 1 casa → 63.
 */
export function roundScaled(value: Ratio, digits: number): bigint {
  const scaled = value.num * 10n ** BigInt(digits);
  const negative = scaled < 0n;
  const magnitude = negative ? -scaled : scaled;
  let quotient = magnitude / value.den;
  if ((magnitude % value.den) * 2n >= value.den) quotient += 1n;
  return negative ? -quotient : quotient;
}

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}

/** Soma exata de frações com denominadores positivos (ex.: ritmos de canais com datas diferentes). */
export function sumRatios(values: readonly Ratio[]): Ratio {
  return values.reduce<Ratio>((sum, value) => {
    const den = (sum.den / gcd(sum.den, value.den)) * value.den;
    return ratio(sum.num * (den / sum.den) + value.num * (den / value.den), den);
  }, ratio(0));
}

/** Parte inteira (para baixo) de uma fração não negativa. */
export function floorRatio(value: Ratio): bigint {
  return value.num / value.den;
}
