import type { RefObject } from "react";
import { GENERAL, marketplaceName, type Marketplace } from "../domain/marketplace";

type Props = {
  headRef: RefObject<HTMLDivElement | null>;
  yearRef: RefObject<HTMLSelectElement | null>;
  clientName: string;
  markets: readonly Marketplace[];
  scope: string;
  year: number;
  /** Anos com lançamentos do cliente e o atual, do mais recente para o mais antigo. */
  years: readonly number[];
  canReport: boolean;
  onScope: (scope: string) => void;
  onYear: (year: number) => void;
  onReport: () => void;
  onClose: () => void;
};

/** Cabeçalho fixo do resumo do ano: título, marketplace, ano, PDF e fechar. */
export function YearHead({
  headRef,
  yearRef,
  clientName,
  markets,
  scope,
  year,
  years,
  canReport,
  onScope,
  onYear,
  onReport,
  onClose,
}: Props) {
  const scopeName = scope === GENERAL ? "Geral" : marketplaceName(markets.find(m => m.id === scope));
  return (
    <div ref={headRef} className="year-head">
      <div>
        <h2 id="ano-titulo">Resumo de {year}</h2>
        <p>
          {clientName} · {scopeName}
        </p>
      </div>
      <div className="year-controls">
        <label className="sr-only" htmlFor="ano-escopo">
          Marketplace
        </label>
        <select id="ano-escopo" className="control" value={scope} onChange={e => onScope(e.target.value)}>
          <option value={GENERAL}>Geral (todos)</option>
          {markets.map(m => (
            <option key={m.id} value={m.id}>
              {marketplaceName(m)}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="ano-ano">
          Ano
        </label>
        <select
          ref={yearRef}
          id="ano-ano"
          className="control"
          value={year}
          onChange={e => onYear(Number(e.target.value))}
        >
          {[...new Set([year, ...years])].map(y => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <button type="button" className="btn-secondary" disabled={!canReport} onClick={onReport}>
          PDF do ano
        </button>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Fechar
        </button>
      </div>
    </div>
  );
}
