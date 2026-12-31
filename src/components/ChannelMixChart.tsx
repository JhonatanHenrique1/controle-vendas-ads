import { useId } from "react";
import { formatMetric, formatMoney, formatShare, formatVariation } from "../domain/format";
import type { ChannelMixRow } from "../domain/channelMix";
import type { Ratio } from "../domain/ratio";
import { totalsChangeMath } from "../ui/realMath";
import { HelpNote } from "./HelpNote";

const percent = (share: Ratio | null): number => (share === null ? 0 : (Number(share.num) / Number(share.den)) * 100);

/** O canal leva mais do gasto em Ads do que entrega de faturamento, com folga de 5 pontos? */
export function heavyOnAds({ revenueShare, adsSpendShare }: ChannelMixRow): boolean {
  if (!revenueShare || !adsSpendShare) return false;
  return (
    adsSpendShare.num * revenueShare.den * 100n > (revenueShare.num * 100n + 5n * revenueShare.den) * adsSpendShare.den
  );
}

type Props = { rows: readonly ChannelMixRow[]; comparison: string; scopeName: string };

/** Qual canal sustenta o faturamento e qual consome o Ads: as duas partes lado a lado, por canal. */
export function ChannelMixChart({ rows, comparison, scopeName }: Props) {
  const titleId = useId();
  if (rows.length < 2) return null;
  const scale = Math.max(...rows.flatMap(row => [percent(row.revenueShare), percent(row.adsSpendShare)])) || 1;
  return (
    <section className="panel channel-mix" aria-labelledby={titleId}>
      <div className="help-row">
        <h2 id={titleId} className="panel-title">
          Mix de canais
        </h2>
        <HelpNote label="Como ler o mix de canais">
          Cada canal tem duas barras: a parte dele no faturamento e a parte dele no gasto em Ads de {scopeName}. Barra
          de Ads maior que a de faturamento quer dizer que o canal consome mais verba do que entrega. A variação compara
          o faturamento {comparison}; ≈ indica comparação pelo ritmo diário de um período parcial.
        </HelpNote>
      </div>
      <div className="channel-mix__scroll" role="region" aria-labelledby={titleId} tabIndex={0}>
        <table className="channel-mix__table">
          <thead>
            <tr>
              <th scope="col">Canal</th>
              <th scope="col">
                <span className="channel-mix__key channel-mix__key--revenue" />% do faturamento
                <span className="channel-mix__key channel-mix__key--ads" />% do gasto em Ads
              </th>
              <th scope="col" className="channel-mix__number">
                Ads s/ faturamento
              </th>
              <th scope="col" className="channel-mix__number">
                Retorno s/ Ads
              </th>
              <th scope="col" className="channel-mix__number">
                Faturamento {comparison}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const heavy = heavyOnAds(row);
              const change = row.change?.available ? row.change.tenthsOfPercent : null;
              return (
                <tr
                  key={row.id}
                  title={`${row.name}: faturamento ${formatMoney(row.revenue)}, Ads ${formatMoney(row.ads)}`}
                >
                  <th scope="row">
                    <span className="channel-mix__name">{row.name}</span>
                    {heavy && <small className="channel-mix__flag">Pesa mais no Ads</small>}
                  </th>
                  <td className="channel-mix__bars">
                    <div className="channel-mix__bar">
                      <span
                        className="channel-mix__fill channel-mix__fill--revenue"
                        style={{ width: `calc(var(--mix-room) * ${(percent(row.revenueShare) / scale).toFixed(4)})` }}
                      />
                      <b>{formatShare(row.revenueShare)}</b>
                      <i>{formatMoney(row.revenue)}</i>
                    </div>
                    <div className="channel-mix__bar">
                      <span
                        className="channel-mix__fill channel-mix__fill--ads"
                        style={{ width: `calc(var(--mix-room) * ${(percent(row.adsSpendShare) / scale).toFixed(4)})` }}
                      />
                      <b>{formatShare(row.adsSpendShare)}</b>
                      <i>{formatMoney(row.ads)}</i>
                    </div>
                  </td>
                  <td className="channel-mix__number">{formatShare(row.adsShare)}</td>
                  <td className="channel-mix__number">
                    {row.returnOnAds ? formatMetric("roas", { defined: true, value: row.returnOnAds }) : "—"}
                  </td>
                  <td className="channel-mix__number">
                    {change === null ? (
                      <span title="Sem base comparável">—</span>
                    ) : (
                      <span
                        className={`variation variation--${change > 0n ? "favorable" : change < 0n ? "unfavorable" : "neutral"}`}
                        title={
                          totalsChangeMath("revenue", row.sides.current, row.sides.previous, {
                            changes: { revenue: row.change! },
                            estimate: row.estimate,
                          }) ?? undefined
                        }
                      >
                        {change > 0n ? "▲ " : change < 0n ? "▼ " : ""}
                        {row.estimate && "≈ "}
                        {formatVariation(change)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
