import { useId, useState } from "react";
import { formatMetric, formatMoney, formatMoneyRatio, formatPairs, formatShare } from "../domain/format";
import type { compareMarketplaces, ComparisonColumn } from "../domain/marketplaceComparison";

const rows: readonly [string, (column: ComparisonColumn) => string][] = [
  ["Faturamento", c => formatMoney(c.revenue)],
  ["Participação no faturamento", c => formatShare(c.share)],
  ["Pares vendidos", c => formatPairs(c.pairs)],
  ["Ticket médio por par", c => (c.ticket ? formatMoneyRatio(c.ticket) : "—")],
  ["Gasto em Ads", c => formatMoney(c.ads)],
  ["Ads sobre faturamento", c => formatShare(c.adsShare)],
  ["Retorno s/ Ads", c => (c.returnOnAds ? formatMetric("roas", { defined: true, value: c.returnOnAds }) : "—")],
];

export function MarketplaceComparison({ comparison }: { comparison: ReturnType<typeof compareMarketplaces> }) {
  const heading = useId();
  const note = useId();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const { groups, total } = comparison;
  const columns = groups.flatMap(group => [
    { id: group.id, name: group.name, value: group, group, detail: false },
    ...(expanded.has(group.id) && group.variants.length > 1
      ? group.variants.map(variant => ({
          id: `${group.id}:${variant.id}`,
          name: variant.name,
          value: variant,
          group,
          detail: true,
        }))
      : []),
  ]);
  function toggle(id: string) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return (
    <section className="marketplace-comparison" aria-labelledby={heading}>
      <h2 id={heading}>Comparativo por marketplace</h2>
      {columns.length === 0 ? (
        <p className="form-hint">Nenhum lançamento para os filtros e o período selecionados.</p>
      ) : (
        <>
          <p className="form-hint" id={note}>
            A participação usa o faturamento total da seleção. Retorno s/ Ads divide o faturamento total pelo gasto em
            Ads e inclui vendas orgânicas.
          </p>
          <div className="marketplace-comparison__scroll" role="region" aria-labelledby={heading} tabIndex={0}>
            <table aria-describedby={note}>
              <thead>
                <tr>
                  <th scope="col">Indicador</th>
                  {columns.map(({ id, name, group, detail }) => (
                    <th key={id} scope="col" className={detail ? "marketplace-comparison__detail" : undefined}>
                      {detail ? (
                        <>
                          <small>Canal de {group.name}</small>
                          {name}
                        </>
                      ) : (
                        name
                      )}
                      {!detail && group.variants.length > 1 && (
                        <>
                          <small>Soma de {group.variants.length} canais</small>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => toggle(id)}
                            aria-expanded={expanded.has(id)}
                            aria-label={`${expanded.has(id) ? "Recolher" : "Expandir"} canais de ${name}`}
                          >
                            {expanded.has(id) ? "Recolher" : "Ver canais"}
                          </button>
                        </>
                      )}
                    </th>
                  ))}
                  <th scope="col" className="marketplace-comparison__total">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, format]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {columns.map(column => (
                      <td key={column.id} className={column.detail ? "marketplace-comparison__detail" : undefined}>
                        {format(column.value)}
                      </td>
                    ))}
                    <td className="marketplace-comparison__total">{format(total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
