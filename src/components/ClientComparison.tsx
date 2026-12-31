import { useMemo, useState } from "react";
import { monthlySlices, type StoreRange } from "../domain/consolidated";
import { formatMetric } from "../domain/format";
import type { Workspace } from "../domain/marketplace";
import type { MetricId } from "../domain/metrics";
import { formatPeriodShort, periodKey, type CalendarDay } from "../domain/period";
import { chartPanels, clientMonths, largestValue, magnitude, podiumNote } from "../ui/clientComparison";
import { indicators as listIndicators } from "../ui/indicators";
import { count } from "../ui/texts";
import { ClientMonthChart } from "./ClientMonthChart";
import { HelpNote } from "./HelpNote";

const indicators = listIndicators("revenue", "pairs", "ads", "roas", "adsPerPair", "avgPerDay");

const allOrSelected = (ids: string[], selection: ReadonlySet<string> | null) =>
  ids.filter(id => !selection || selection.has(id));
function toggle(ids: string[], selection: ReadonlySet<string> | null, id: string) {
  const next = new Set(allOrSelected(ids, selection));
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

type Props = { base: Workspace; stores: ReadonlySet<string>; range: StoreRange; today: CalendarDay };

export function ClientComparison({ base, stores, range, today }: Props) {
  const [indicator, setIndicator] = useState<MetricId>("revenue");
  const [clientSelection, setClientSelection] = useState<ReadonlySet<string> | null>(null);
  const [months, setMonths] = useState<{ key: string; ids: ReadonlySet<string> } | null>(null);
  const slices = useMemo(() => monthlySlices(range), [range]);
  const monthIds = slices.map(slice => periodKey(slice.period));
  const monthKey = monthIds.join(",");
  const monthSelection = months?.key === monthKey ? months.ids : null;
  const clientIds = base.clients.map(client => client.id);
  const activeClients = allOrSelected(clientIds, clientSelection);
  const activeMonths = allOrSelected(monthIds, monthSelection);
  const matrix = useMemo(() => clientMonths(base, slices, stores, today), [base, slices, stores, today]);
  const panels = chartPanels(matrix, activeMonths, activeClients, indicator);
  const max = largestValue(panels, indicator);
  const limit = magnitude(max) || 1;

  return (
    <section className="panel client-comparison" aria-labelledby="client-comparison-title">
      <div className="weekly-section-heading">
        <div className="help-row">
          <h2 className="panel-title" id="client-comparison-title">
            Comparação entre clientes
          </h2>
          <HelpNote label="Como ler a comparação entre clientes">
            Cada barra soma as lojas marcadas daquele cliente. Todos os gráficos usam a mesma escala.{" "}
            {range.kind === "months"
              ? "Setas e percentuais comparam cada cliente com o mês anterior. ≈ indica comparação pelo ritmo diário."
              : "Cada gráfico mostra os lançamentos diários na parte do mês incluída nos 30 dias."}
          </HelpNote>
        </div>
        <span className="badge" role="status">
          {count(panels.length, "mês", "meses")} · {count(activeClients.length, "cliente", "clientes")}
        </span>
      </div>

      <div className="client-comparison__filters">
        <fieldset>
          <legend>Clientes no gráfico</legend>
          <div className="comparison-choices">
            {base.clients.map(client => (
              <label key={client.id}>
                <input
                  type="checkbox"
                  checked={activeClients.includes(client.id)}
                  onChange={() => setClientSelection(toggle(clientIds, clientSelection, client.id))}
                />
                {client.name}
              </label>
            ))}
          </div>
        </fieldset>
        <IndicatorSelect value={indicator} onChange={setIndicator} />
      </div>
      {slices.length > 1 && (
        <fieldset>
          <legend>Meses no gráfico</legend>
          <div className="comparison-choices">
            {slices.map(slice => {
              const key = periodKey(slice.period);
              return (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={activeMonths.includes(key)}
                    onChange={() => setMonths({ key: monthKey, ids: toggle(monthIds, monthSelection, key) })}
                  />
                  {formatPeriodShort(slice.period)}
                </label>
              );
            })}
            {monthSelection && (
              <button type="button" className="btn-link" onClick={() => setMonths(null)}>
                Marcar todos os meses
              </button>
            )}
          </div>
        </fieldset>
      )}
      {!activeClients.length || !panels.length ? (
        <p className="form-hint">Selecione pelo menos um cliente e um mês para comparar.</p>
      ) : (
        <>
          <p className="comparison-scale form-hint">
            {max
              ? `Escala comum de 0 a ${formatMetric(indicator, max)}.`
              : "Sem valores positivos na escala selecionada."}
          </p>
          <p className="comparison-podium-note form-hint">{podiumNote(indicator)}</p>
          <div className="comparison-panels">
            {panels.map(panel => (
              <ClientMonthChart key={panel.key} panel={panel} indicator={indicator} limit={limit} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function IndicatorSelect({ value, onChange }: { value: MetricId; onChange: (id: MetricId) => void }) {
  return (
    <div className="field">
      <label className="field-label" htmlFor="client-chart-metric">
        Indicador
      </label>
      <select
        id="client-chart-metric"
        className="control"
        value={value}
        onChange={event => {
          const next = indicators.find(item => item.id === event.currentTarget.value);
          if (next) onChange(next.id);
        }}
      >
        {indicators.map(item => (
          <option value={item.id} key={item.id}>
            {item.label}
          </option>
        ))}
      </select>
    </div>
  );
}
