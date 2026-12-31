import { useMemo } from "react";
import { EMPTY_VALUE, formatMoneyRatio, formatPairs, formatShare, formatVariation } from "../domain/format";
import type { MetricValue } from "../domain/metrics";
import type { CalendarDay } from "../domain/period";
import { roundScaled, type Ratio } from "../domain/ratio";
import type { MonthlyRecord } from "../domain/record";
import { divideRatios, monthSpans, yearEvolution, type YearTotals, type YearVersus } from "../domain/yearEvolution";
import { valueChangeMath } from "../ui/realMath";
import { count } from "../ui/texts";

type Props = {
  /** Lançamentos das lojas escolhidas, já somados por mês. */
  records: readonly MonthlyRecord[];
  lastYear: number;
  today: CalendarDay;
  /** Lojas com lançamento em cada ano. */
  stores: ReadonlyMap<number, number>;
};

/** Só parte dos meses do ano tem par no anterior: a variação fica na linha desse trecho, não ao lado do total do ano. */
const comparesPart = (months: readonly number[], versus: YearVersus) => versus.months.length < months.length;

/** Os anos lado a lado, um por linha. Ticket, Ads em % e Ads por par saem das somas do ano, nunca da média dos meses. */
export function YearEvolution({ records, lastYear, today, stores }: Props) {
  const rows = useMemo(() => yearEvolution(records, lastYear, today), [records, lastYear, today]);
  if (rows.length < 2) return null;
  const partial = rows.some(({ months, versus }) => versus && (!versus.previousWhole || comparesPart(months, versus)));
  const estimate = rows.some(row => row.versus?.estimate);
  const storeNotes = rows.flatMap(({ year, versus }) => {
    const now = stores.get(year),
      before = versus && stores.get(versus.year);
    return now && before && now !== before
      ? [`${versus.year} tem ${count(before, "loja lançada", "lojas lançadas")} e ${year} tem ${now}`]
      : [];
  });
  return (
    <section className="panel year-evolution" aria-labelledby="evolucao-anual">
      <h2 id="evolucao-anual" className="panel-title">
        Evolução anual
      </h2>
      <div className="year-table-wrap" role="region" aria-labelledby="evolucao-anual" tabIndex={0}>
        <table className="year-table" aria-describedby="evolucao-anual-nota">
          <thead>
            <tr>
              {["Ano", "Faturamento", "Pares vendidos", "Ticket médio", "Gasto em Ads", "Ads em %", "Ads por par"].map(
                name => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ year, months, complete, inProgress, totals, versus }) => {
              const part = versus !== null && comparesPart(months, versus);
              return [
                <tr key={year}>
                  <th scope="row">
                    <strong>{year}</strong>{" "}
                    <small>
                      {complete ? "ano completo" : `${monthSpans(months)}${inProgress ? ", em andamento" : ""}`}
                    </small>
                  </th>
                  <Cells totals={totals} versus={part ? null : versus} />
                </tr>,
                part && (
                  <tr key={`${year}/part`} className="year-evolution__base">
                    <th scope="row">
                      Mesmo período de {year} <small>{monthSpans(versus.months)}</small>
                    </th>
                    <Cells totals={versus.current} versus={versus} />
                  </tr>
                ),
                versus && !versus.previousWhole && (
                  <tr key={`${year}/base`} className="year-evolution__base">
                    <th scope="row">
                      Mesmo período de {versus.year}{" "}
                      <small>
                        {monthSpans(versus.months)}
                        {versus.estimate ? ", nos mesmos dias" : ""}
                      </small>
                    </th>
                    <Cells totals={versus.before} versus={null} estimate={versus.estimate} />
                  </tr>
                ),
              ];
            })}
          </tbody>
        </table>
      </div>
      <p id="evolucao-anual-nota" className="form-hint">
        A variação compara com o ano anterior
        {partial ? "; onde há a linha “Mesmo período”, só com os meses lançados nos dois anos" : ""}.
        {estimate && " ≈ indica mês parcial: o ano anterior entra reduzido aos mesmos dias."}
        {storeNotes.length > 0 && ` A conta usa todas as lojas escolhidas: ${storeNotes.join("; ")}.`}
      </p>
    </section>
  );
}

function Cells({
  totals,
  versus,
  estimate = false,
}: {
  totals: YearTotals;
  versus: YearVersus | null;
  estimate?: boolean;
}) {
  const { revenue, pairs, ads } = totals;
  const ticket = divideRatios(revenue, pairs),
    perPair = divideRatios(ads, pairs);
  const mark = estimate ? "≈ " : "";
  const money = (value: Ratio | null) => (value ? formatMoneyRatio(value) : EMPTY_VALUE);
  return (
    <>
      <td>
        {mark}
        {money(revenue)} <Change versus={versus} id="revenue" />
      </td>
      <td>
        {mark}
        {formatPairs(roundScaled(pairs, 0))} <Change versus={versus} id="pairs" />
      </td>
      <td>
        {money(ticket)} <Change versus={versus} id="ticket" />
      </td>
      <td>
        {mark}
        {money(ads)}
      </td>
      <td>{formatShare(divideRatios(ads, revenue))}</td>
      <td>{money(perPair)}</td>
    </>
  );
}

function Change({ versus, id }: { versus: YearVersus | null; id: "revenue" | "pairs" | "ticket" }) {
  const of = versus?.changes[id];
  if (!versus || !of?.available) return null;
  const { estimate } = versus;
  const side = (totals: YearTotals): MetricValue => {
    const value = id === "ticket" ? divideRatios(totals.revenue, totals.pairs) : totals[id];
    return value ? { defined: true, value } : { defined: false, reason: "noPairs" };
  };
  const math = valueChangeMath(id === "pairs" ? "pairs" : "revenue", side(versus.current), side(versus.before), of);
  const tone = of.tenthsOfPercent > 0n ? "favorable" : of.tenthsOfPercent < 0n ? "unfavorable" : "neutral";
  return (
    <small className={`variation--${tone}`} title={math ?? undefined}>
      {estimate ? "≈ " : ""}
      {formatVariation(of.tenthsOfPercent)}
    </small>
  );
}
