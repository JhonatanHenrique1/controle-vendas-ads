import type { Decomposition } from "../domain/decomposition";
import { formatMoneyRatio, formatVariation } from "../domain/format";

/** Abaixo de 2% para cima ou para baixo, a leitura é "estável". */
export const STABLE_TENTHS = 20n;
const stable = (tenths: bigint) => tenths > -STABLE_TENTHS && tenths < STABLE_TENTHS;
const moved = (tenths: bigint) => (tenths > 0n ? "subiu" : "caiu");
const magnitude = (value: bigint) => (value < 0n ? -value : value);

/**
 * O que mudou entre os dois lados em uma linha: para onde foi o faturamento, se foi volume ou
 * ticket que puxou, e o que aconteceu com o Ads por par.
 */
export function diagnose(d: Decomposition): string {
  const ticketValue = d.current.ticket ? formatMoneyRatio(d.current.ticket) : null;
  const volume = stable(d.pairs)
    ? `volume estável (${formatVariation(d.pairs)} pares)`
    : `volume ${moved(d.pairs)} ${formatVariation(d.pairs)} em pares`;
  const ticket =
    d.ticket === null || ticketValue === null
      ? null
      : stable(d.ticket)
        ? `ticket médio estável (${ticketValue})`
        : `ticket médio ${moved(d.ticket)} ${formatVariation(d.ticket)} (${ticketValue})`;

  let text: string;
  if (stable(d.revenue)) {
    text = `Faturamento estável (${formatVariation(d.revenue)}): ${[volume, ticket].filter(Boolean).join(" e ")}`;
  } else {
    const head = `Faturamento ${moved(d.revenue)} ${formatVariation(d.revenue)}: puxado por `;
    if (ticket === null || magnitude(d.volumeEffect) >= magnitude(d.ticketEffect)) {
      const other = ticket === null ? "" : stable(d.ticket!) ? `, com ${ticket}` : `; o ${ticket}`;
      text = `${head}volume (${formatVariation(d.pairs)} pares)${other}`;
    } else {
      const other = stable(d.pairs) ? `, com ${volume}` : `; o ${volume}`;
      text = `${head}ticket médio (${formatVariation(d.ticket!)}, ${ticketValue})${other}`;
    }
  }

  if (d.adsPerPair !== null) {
    const figure = `(${formatVariation(d.adsPerPair)} no Ads/par)`;
    text += stable(d.adsPerPair)
      ? `, com eficiência de Ads estável ${figure}`
      : d.adsPerPair > 0n
        ? `, mas a eficiência de Ads piorou ${figure}`
        : `, e a eficiência de Ads melhorou ${figure}`;
  }
  text += ".";
  return d.estimate ? `Pelo ritmo diário, ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
}
