import { useState } from "react";
import {
  annualIndicators,
  annualProblem,
  readAnnualOptions,
  saveAnnualOptions,
  setAnnualItem,
  tickAll,
  type AnnualItem,
} from "../domain/annualReport";
import { GENERAL, marketplaceName, type Workspace } from "../domain/marketplace";
import { REPORT_INDICATORS } from "../domain/performanceReport";
import type { CalendarDay } from "../domain/period";
import { getBrowserStorage } from "../storage/base";
import { useModalDialog } from "../ui/useModalDialog";
import { usePerformancePdf } from "../ui/usePerformancePdf";

type Props = {
  base: Workspace;
  clientId: string;
  clientName: string;
  initialScope: string;
  initialYear: number;
  today: CalendarDay;
  dirty: boolean;
  onClose: () => void;
};

/** Escolha do que entra no PDF do ano. Só consulta: nenhum lançamento é alterado. */
export function AnnualReportDialog({
  base,
  clientId,
  clientName,
  initialScope,
  initialYear,
  today,
  dirty,
  onClose,
}: Props) {
  const ref = useModalDialog();
  const pdf = usePerformancePdf();
  const [options, setOptions] = useState(() => readAnnualOptions(getBrowserStorage()));
  const [remembered, setRemembered] = useState(true);
  const [year, setYear] = useState(initialYear);
  const [chosenScope, setScope] = useState(initialScope);

  const records = base.records.filter(row => row.clientId === clientId);
  const markets = base.marketplaces.filter(
    item =>
      item.clientId === clientId && (item.kind === "marketplace" || records.some(row => row.marketplaceId === item.id)),
  );
  const scope = markets.some(item => item.id === chosenScope) ? chosenScope : GENERAL;
  const general = scope === GENERAL;
  const years = [...new Set([year, today.year, ...records.map(row => row.year)])].sort((a, b) => b - a);
  const empty = !records.some(row => row.year === year && (general || row.marketplaceId === scope));
  const problem = empty ? `Não há meses salvos em ${year} para este filtro.` : annualProblem(options, general);

  const charted = REPORT_INDICATORS.find(item => item.id === annualIndicators(options)[0])?.label;

  // Trocar a escolha apaga o aviso do arquivo anterior, que não tem essa mudança.
  function change(next: typeof options) {
    pdf.clear();
    setOptions(next);
    setRemembered(saveAnnualOptions(getBrowserStorage(), next));
  }
  const choice = (id: AnnualItem, label: string) => (
    <label key={id}>
      <input
        type="checkbox"
        name={id}
        checked={options[id]}
        onChange={event => change(setAnnualItem(options, id, event.currentTarget.checked))}
      />
      {label}
    </label>
  );

  return (
    <dialog
      ref={ref}
      className="dialog annual-dialog"
      aria-labelledby="relatorio-anual-titulo"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="relatorio-anual-titulo" className="dialog-title">
        Relatório anual em PDF
      </h2>
      <p className="dialog-text">{clientName}. Desmarque o que não deve aparecer no arquivo.</p>
      <div className="annual-dialog__filters">
        <div className="field">
          <label className="field-label" htmlFor="relatorio-anual-ano">
            Ano
          </label>
          <select
            id="relatorio-anual-ano"
            className="control"
            value={year}
            onChange={event => {
              pdf.clear();
              setYear(Number(event.target.value));
            }}
          >
            {years.map(item => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="relatorio-anual-escopo">
            Marketplace
          </label>
          <select
            id="relatorio-anual-escopo"
            className="control"
            value={scope}
            onChange={event => {
              pdf.clear();
              setScope(event.target.value);
            }}
          >
            <option value={GENERAL}>Geral (todos)</option>
            {markets.map(item => (
              <option key={item.id} value={item.id}>
                {marketplaceName(item)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset>
        <legend>Indicadores</legend>
        <div className="annual-dialog__choices">{REPORT_INDICATORS.map(item => choice(item.id, item.label))}</div>
      </fieldset>
      <fieldset>
        <legend>Aumento ou queda</legend>
        <div className="annual-dialog__choices annual-dialog__choices--wide">
          {choice("vsMonth", "Contra o mês anterior")}
          {choice("vsYear", `Contra ${year - 1} (cada mês e o total do ano)`)}
        </div>
      </fieldset>
      <fieldset>
        <legend>Partes do relatório</legend>
        <div className="annual-dialog__choices">
          {choice("cards", "Totais do ano")}
          {choice("chart", charted ? `Gráfico mês a mês (${charted})` : "Gráfico mês a mês")}
          {choice("months", "Tabela mês a mês")}
          {general && choice("markets", "Ano por marketplace")}
          {choice("notes", "Observações e critérios")}
        </div>
      </fieldset>
      <p className="form-hint">
        {remembered
          ? "A escolha fica guardada neste computador e vale para todos os clientes."
          : "Não foi possível guardar a escolha neste computador; ela vale só até fechar esta janela."}{" "}
        O arquivo usa apenas valores salvos.
      </p>
      {dirty && <p className="form-hint">Há alterações não salvas na tela do mês. Elas não entram no arquivo.</p>}
      <div role="status" aria-atomic="true">
        {pdf.feedback && !pdf.feedback.error && <p className="form-hint">{pdf.feedback.text}</p>}
      </div>
      <div role="alert" aria-atomic="true">
        {(problem ?? (pdf.feedback?.error ? pdf.feedback.text : null)) && (
          <p className="field-error">{problem ?? pdf.feedback?.text}</p>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn-link annual-dialog__all" onClick={() => change(tickAll(options, general))}>
          Marcar tudo
        </button>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Fechar
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={pdf.busy || problem !== null}
          aria-busy={pdf.busy}
          onClick={() => void pdf.generate(base, clientId, scope, { kind: "year", year, options }, today)}
        >
          {pdf.busy ? "Gerando PDF…" : "Gerar PDF"}
        </button>
      </div>
    </dialog>
  );
}
