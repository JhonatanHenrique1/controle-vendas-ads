import type { MetricId, MetricValue } from "./metrics";

export type PodiumPlace = { place: 1 | 2 | 3; tied: boolean };

/** Pódio dos valores salvos, sem arredondamento nem desempate arbitrário. */
export function rankPodium(
  metric: MetricId,
  entries: readonly { id: string; value: MetricValue | null | undefined }[],
): ReadonlyMap<string, PodiumPlace> {
  // Gasto isolado não define desempenho; Retorno s/ Ads e Ads/par permitem avaliar eficiência.
  if (metric === "ads") return new Map();
  const candidates = entries.flatMap(({ id, value }) =>
    value?.defined && (value.value.num > 0n || (metric === "adsPerPair" && value.value.num === 0n))
      ? [{ id, value: value.value }]
      : [],
  );
  const compare = (a: (typeof candidates)[number], b: (typeof candidates)[number]) => {
    const difference = a.value.num * b.value.den - b.value.num * a.value.den;
    const sign = difference < 0n ? -1 : difference > 0n ? 1 : 0;
    return metric === "adsPerPair" ? sign : -sign;
  };
  candidates.sort(compare);
  const result = new Map<string, PodiumPlace>();
  let place = 1;
  for (let index = 0; index < candidates.length; index++) {
    const entry = candidates[index]!;
    if (index > 0 && compare(entry, candidates[index - 1]!) !== 0) place = index + 1;
    if (place > 3) break;
    const tied =
      (index > 0 && compare(entry, candidates[index - 1]!) === 0) ||
      (index + 1 < candidates.length && compare(entry, candidates[index + 1]!) === 0);
    result.set(entry.id, { place: place as 1 | 2 | 3, tied });
  }
  return result;
}
