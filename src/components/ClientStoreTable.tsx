import { compareStoreTotals } from "../domain/consolidated";
import { STORE_INDICATORS, storeMetric, valueTone, type StoreGroup, type StoreSummary } from "../ui/storeComparison";
import { totalsChangeMath } from "../ui/realMath";
import { AnimatedValue } from "./AnimatedValue";
import { MetricTrend } from "./MetricTrend";

type Props = {
  /** Cliente só com as lojas escolhidas. */
  client: StoreGroup;
  rows: StoreSummary["rows"];
  previousRows: StoreSummary["rows"];
  totals: StoreSummary["totals"];
  comparison: string;
};

/**
 * Uma tabela por cliente: rótulos uma vez no cabeçalho, números alinhados para comparar
 * os marketplaces de cima a baixo. Rolagem horizontal só dentro do painel.
 */
export function ClientStoreTable({ client, rows, previousRows, totals, comparison }: Props) {
  const recorded = client.stores.filter(store => rows.has(store.id)).length;
  const headingId = `lojas-cliente-${client.id}`;
  return (
    <article className="panel store-detail-client" aria-labelledby={headingId}>
      <header className="store-detail-client-head">
        <h3 id={headingId}>{client.name}</h3>
        <span className="form-hint">
          {recorded} de {client.stores.length} com lançamento
        </span>
      </header>
      <div className="store-table-wrap" tabIndex={0} role="region" aria-labelledby={headingId}>
        <table className="store-table wrap-head">
          <colgroup>
            <col className="store-col--name" />
            {STORE_INDICATORS.map(({ id }) => (
              <col key={id} className={`store-col--${id}`} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Marketplace</th>
              {STORE_INDICATORS.map(({ id, label }) => (
                <th scope="col" key={id}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {client.stores.map(store => {
              const row = rows.get(store.id);
              const trend = compareStoreTotals(row, previousRows.get(store.id));
              return (
                <tr key={store.id} className={row ? undefined : "store-table__empty"}>
                  <th scope="row">
                    {store.name}
                    {row?.days ? (
                      <small>
                        {row.days} {row.days === 1 ? "dia" : "dias"}
                      </small>
                    ) : null}
                  </th>
                  {row ? (
                    STORE_INDICATORS.map(({ id, unit }) => (
                      <td key={id} className={valueTone(unit)}>
                        <AnimatedValue id={unit} value={storeMetric(row.metrics, id)} />
                        {id === "revenue" && (
                          <MetricTrend
                            id="revenue"
                            change={trend?.changes.revenue}
                            comparison={comparison}
                            estimate={trend?.estimate}
                            math={totalsChangeMath("revenue", row, previousRows.get(store.id), trend)}
                          />
                        )}
                      </td>
                    ))
                  ) : (
                    <td colSpan={STORE_INDICATORS.length}>Sem lançamento neste período</td>
                  )}
                </tr>
              );
            })}
          </tbody>
          {recorded > 1 && totals && (
            <tfoot>
              <tr>
                <th scope="row">Total do cliente</th>
                {STORE_INDICATORS.map(({ id, unit }) => (
                  <td key={id}>
                    <AnimatedValue id={unit} value={storeMetric(totals, id)} />
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </article>
  );
}
