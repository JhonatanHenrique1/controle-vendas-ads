import { formatMetric, formatMoney, formatPairs } from "../domain/format";
import { capFor, effectiveLimit, savedRecord, type Marketplace, type Workspace } from "../domain/marketplace";
import type { Period } from "../domain/period";
import { ticketPerPair } from "../domain/ticket";
import type { PeriodGroup } from "../ui/periodOptions";
import { HelpNote } from "./HelpNote";
import { PeriodSelect } from "./PeriodSelect";

type Props = {
  base: Workspace;
  clientId: string;
  markets: readonly Marketplace[];
  period: Period;
  periodGroups: readonly PeriodGroup[];
  onPeriodChange: (period: Period) => void;
  onOpen: (marketplaceId: string) => void;
  onQuickEntry: () => void;
};

/** Visão geral: escolhe o mês e mostra o que cada marketplace já tem lançado. */
export function OverviewEntry({
  base,
  clientId,
  markets,
  period,
  periodGroups,
  onPeriodChange,
  onOpen,
  onQuickEntry,
}: Props) {
  const rows = markets
    .map(market => ({ market, record: savedRecord(base, clientId, market.id, period) }))
    .filter(({ market, record }) => market.kind !== "legacy" || record !== null);
  return (
    <section className="panel overview-form" aria-labelledby="lancar-marketplace-titulo">
      <div className="help-row">
        <h2 id="lancar-marketplace-titulo" className="panel-title">
          Lançar por marketplace
        </h2>
        <HelpNote label="Como lançar por marketplace">
          Lance todos de uma vez ou abra um marketplace da lista para ver e preencher só ele. A visão geral soma todos
          sozinha.
        </HelpNote>
      </div>
      <div className="field">
        <PeriodSelect value={period} groups={periodGroups} onChange={onPeriodChange} />
      </div>
      <button type="button" id="abrir-rapido" className="btn-primary quick-open" onClick={onQuickEntry}>
        Lançar todos de uma vez
      </button>

      <div className="market-breakdown">
        {rows.map(({ market, record }) => {
          const limit = effectiveLimit(base, clientId, period, market.id);
          const cap = record && limit !== null ? capFor(record, limit) : null;
          // Vendeu sem gastar: não é mérito do teto, e sim venda orgânica.
          const organic =
            record !== null && record.adsSpendCents === 0 && (record.pairsSold > 0 || record.revenueCents > 0);
          const above = record && cap && BigInt(record.adsSpendCents) * cap.den > cap.num;
          return (
            <button type="button" className="market-row" key={market.id} onClick={() => onOpen(market.id)}>
              <span className="market-row__name">{market.name}</span>
              <span className="market-row__pairs">
                {record
                  ? `${formatPairs(record.pairsSold)} ${record.pairsSold === 1 ? "par" : "pares"}`
                  : "Sem lançamento"}
              </span>
              <span className="market-row__caption">
                {record
                  ? `${formatMoney(record.revenueCents)} · Ads ${formatMoney(record.adsSpendCents)} · Ticket/par ${formatMetric("revenue", ticketPerPair(record.pairsSold, record.revenueCents))}`
                  : "Abrir formulário"}
              </span>
              {organic && <span className="market-row__budget">Sem gasto em Ads (orgânico)</span>}
              {record && limit !== null && !organic && (
                <span className={`market-row__budget ${above ? "budget--over" : "budget--within"}`}>
                  {above ? "Acima do teto" : "Dentro do teto"}{" "}
                  {typeof limit === "number" ? "por par" : "em % do faturamento"}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
