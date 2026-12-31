import { useMemo, useState, type FormEvent } from "react";
import { formatMoney, formatPairs } from "../domain/format";
import type { Marketplace, MarketRecord } from "../domain/marketplace";
import { draftFromRecord, validateDraft, type Draft } from "../domain/monthDraft";
import { formatPeriodTitle, type Period } from "../domain/period";
import { pasteColumn } from "../ui/pasteColumn";

const COLUMNS = [
  { field: "pairs", label: "Pares", money: false },
  { field: "revenue", label: "Faturamento", money: true },
  { field: "ads", label: "Ads", money: true },
] as const;
type Column = (typeof COLUMNS)[number]["field"];
type Totals = Record<Column, bigint>;

const sumRecords = (records: readonly { pairsSold: number; revenueCents: number; adsSpendCents: number }[]): Totals =>
  records.reduce(
    (sum, record) => ({
      pairs: sum.pairs + BigInt(record.pairsSold),
      revenue: sum.revenue + BigInt(record.revenueCents),
      ads: sum.ads + BigInt(record.adsSpendCents),
    }),
    { pairs: 0n, revenue: 0n, ads: 0n },
  );
const show = (column: Column, value: bigint) => (column === "pairs" ? formatPairs(value) : formatMoney(value));

function differenceText(column: Column, difference: bigint): string {
  if (difference === 0n) return "confere";
  return difference > 0n ? `faltam ${show(column, difference)}` : `excede em ${show(column, -difference)}`;
}

type Props = {
  markets: readonly Marketplace[];
  source: readonly MarketRecord[];
  clientId: string;
  period: Period;
  onSave: (records: MarketRecord[]) => boolean;
  onCancel: () => void;
};

/** Só substitui o consolidado quando as três somas fecham exatamente. */
export function SplitMonth({ markets, source, clientId, period, onSave, onCancel }: Props) {
  const channels = markets.filter(market => market.kind === "marketplace");
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(
      channels.map(market => [
        market.id,
        draftFromRecord(source.find(record => record.marketplaceId === market.id) ?? null),
      ]),
    ),
  );
  const [attempted, setAttempted] = useState(false);

  const draftOf = (id: string): Draft => drafts[id] ?? draftFromRecord(null);
  const target = useMemo(() => sumRecords(source), [source]);
  const filled = channels
    .filter(market => Object.values(draftOf(market.id)).some(text => text.trim() !== ""))
    .map(market => ({ market, result: validateDraft(draftOf(market.id), period) }));
  const records = filled.flatMap(({ market, result }) =>
    result.ok ? [{ ...result.record, clientId, marketplaceId: market.id }] : [],
  );
  const sums = sumRecords(records);
  const exact =
    filled.length > 0 &&
    records.length === filled.length &&
    COLUMNS.every(({ field }) => target[field] === sums[field]);

  function submit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);
    if (exact) onSave(records);
  }

  return (
    <section className="panel split-month" aria-labelledby="distribuir-titulo">
      <div className="split-heading">
        <h2 id="distribuir-titulo" className="panel-title">
          Detalhar {formatPeriodTitle(period)}
        </h2>
        <button type="button" className="btn-secondary btn-compact" onClick={onCancel}>
          Cancelar distribuição
        </button>
      </div>
      <p className="split-note">
        Informe quanto pertence a cada marketplace. A soma precisa fechar exatamente os totais abaixo; os valores
        originais continuam salvos até você concluir.
      </p>
      <dl className="split-targets">
        {COLUMNS.map(({ field, label }) => (
          <div key={field}>
            <dt>{label} originais</dt>
            <dd>{show(field, target[field])}</dd>
          </div>
        ))}
      </dl>
      <form data-unsaved="true" noValidate onSubmit={submit}>
        <div className="split-rows">
          {channels.map(market => {
            const result = filled.find(row => row.market.id === market.id)?.result;
            return (
              <fieldset key={market.id} className="split-row">
                <legend>{market.name}</legend>
                <div className="split-inputs">
                  {COLUMNS.map(({ field, label, money }) => {
                    const id = `distribuir-${market.id}-${field}`;
                    const type = (text: string) =>
                      setDrafts({ ...drafts, [market.id]: { ...draftOf(market.id), [field]: text } });
                    const error = attempted && result && !result.ok ? result.errors[field] : undefined;
                    return (
                      <div className="field" key={field}>
                        <label className="field-label" htmlFor={id}>
                          {label}
                          {money ? " (R$)" : ""}
                        </label>
                        <input
                          id={id}
                          className="control"
                          inputMode={money ? "decimal" : "numeric"}
                          value={draftOf(market.id)[field]}
                          placeholder="Não informado"
                          onChange={event => type(event.target.value)}
                          onPaste={pasteColumn(type)}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${id}-erro` : undefined}
                        />
                        {error && (
                          <p id={`${id}-erro`} className="field-error">
                            {error}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
        </div>
        <div className="split-differences" role="status" aria-live="polite">
          {COLUMNS.map(({ field, label }) => {
            const difference = target[field] - sums[field];
            return (
              <p key={field} className={difference === 0n ? "budget--within" : ""}>
                {label}: {differenceText(field, difference)}
              </p>
            );
          })}
        </div>
        {attempted && !exact && (
          <p className="field-error" role="alert">
            Preencha os três campos de cada marketplace utilizado e confira as somas. Nenhum dado foi alterado.
          </p>
        )}
        <p className="split-note">
          Deixe os três campos vazios nos canais sem lançamento. Para registrar um mês zerado, digite 0 nos três campos
          de um canal.
        </p>
        <button className="btn-primary" type="submit">
          Concluir distribuição sem alterar os totais
        </button>
      </form>
    </section>
  );
}
