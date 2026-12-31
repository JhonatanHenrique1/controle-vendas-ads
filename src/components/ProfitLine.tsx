import { formatMoney, formatShare } from "../domain/format";
import { pricingIdFor } from "../domain/clientIdentity";
import { GENERAL, scopedRecords, type Workspace } from "../domain/marketplace";
import type { Period } from "../domain/period";
import { estimateProfit } from "../domain/profit";
import { findRecord } from "../domain/record";
import type { PricingClient } from "../ui/pricingSamples";
import { count } from "../ui/texts";
import { ActionNote } from "./ActionNote";

type Props = {
  base: Workspace;
  clientId: string;
  clientName: string;
  period: Period;
  /** `null` enquanto o Precificador não respondeu. */
  pricing: readonly PricingClient[] | null;
  linkedId?: string | undefined;
  /** Abre a planilha do cliente no Precificador. */
  onPrices?: (clientId: string) => void;
  /** Abre Cadastro de clientes, onde a planilha é escolhida. */
  onLink?: () => void;
};

const names = new Intl.ListFormat("pt-BR");

/** Lucro estimado com as margens do Precificador, sempre com o intervalo e o que ficou de fora. */
export function ProfitLine({
  base,
  clientId,
  period,
  pricing,
  linkedId,
  onPrices = () => {},
  onLink = () => {},
}: Props) {
  if (!pricing || pricing.length === 0) return null;
  const source = pricing.find(item => item.id === (linkedId ?? pricingIdFor(clientId)));
  const estimate = source && estimateProfit(base, clientId, period, source.samples);
  if (!estimate) {
    const sold = findRecord(scopedRecords(base, clientId, GENERAL), period) !== null;
    if (!sold)
      return <p className="profit profit--missing">Lucro estimado: aparece depois de lançar as vendas do mês.</p>;
    return source ? (
      <ActionNote
        className="profit profit--missing"
        actions={[{ label: "Cadastrar preços", run: () => onPrices(clientId) }]}
      >
        Lucro estimado: sem preços para as vendas do mês.
      </ActionNote>
    ) : (
      <ActionNote className="profit profit--missing" actions={[{ label: "Vincular preços", run: onLink }]}>
        Lucro estimado: nenhuma planilha do Precificador ligada a este cliente.
      </ActionNote>
    );
  }
  return (
    <details className="profit">
      <summary>
        Lucro estimado: <strong>≈ {formatMoney(estimate.cents)}</strong>
      </summary>
      {
        <>
          <p className="home-note">
            Faturamento com preços cadastrados · {formatMoney(estimate.revenueCents)} ({formatShare(estimate.coverage)}{" "}
            do total)
          </p>
          <p>
            Antes de Ads · {formatMoney(estimate.beforeAdsCents)}
            <br />
            Ads dos canais cobertos · {formatMoney(estimate.coveredAdsCents)}
            <br />
            <strong>Lucro dos canais cobertos · ≈ {formatMoney(estimate.cents)}</strong>
          </p>
          <p className="home-note">
            Entre {formatMoney(estimate.lowCents)} e {formatMoney(estimate.highCents)}, com a menor e a maior margem
            cadastrada.
          </p>
          <ul>
            {estimate.markets.map(market => (
              <li key={market.name}>
                {market.name}: ≈ {formatMoney(market.cents)} (margem média antes de Ads de {formatShare(market.margin)}{" "}
                em {count(market.prices, "preço", "preços")}, menos {formatMoney(market.adsCents)} de Ads)
              </li>
            ))}
          </ul>
          {estimate.uncovered.length > 0 && (
            <p className="home-note">
              Fora da conta, sem preço cadastrado: {names.format(estimate.uncovered)}. A estimativa cobre{" "}
              {formatShare(estimate.coverage)} do faturamento.
            </p>
          )}
          {estimate.extraAds.length > 0 && (
            <ul>
              {estimate.extraAds.map(ad => (
                <li key={ad.name}>
                  {ad.name} · {formatMoney(ad.cents)} em Ads {ad.noSales ? "sem faturamento" : "sem preço cadastrado"}
                </li>
              ))}
            </ul>
          )}
          <p>
            Ads de todos os canais · {formatMoney(estimate.totalAdsCents)}
            <br />
            <strong>Resultado após todo o Ads · ≈ {formatMoney(estimate.afterAllAdsCents)}</strong>
          </p>
          {estimate.uncovered.length > 0 && (
            <p className="home-note">
              O segundo cálculo inclui todo o gasto em Ads, mas não estima o lucro das vendas sem preço cadastrado.
            </p>
          )}
          <p className="home-note">
            É só uma referência: as vendas não são separadas por produto, então a margem é a média simples dos preços.
            Não desconta devoluções nem custos fixos, como aluguel e salários.
          </p>
        </>
      }
    </details>
  );
}
