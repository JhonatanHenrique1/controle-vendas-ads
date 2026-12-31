import { useId, useState } from "react";
import { GENERAL, type Workspace } from "../domain/marketplace";
import { missingMarkets, oneSidedSummary, type OneSidedMarket } from "../domain/performanceReport";
import { monthLabel, periodKey, previousPeriod, type CalendarDay, type Period } from "../domain/period";
import { useConfirm } from "../ui/useConfirm";
import { usePerformancePdf } from "../ui/usePerformancePdf";
import { ConfirmDialog } from "./ConfirmDialog";
import { MonthlyPdfDialog } from "./MonthlyPdfDialog";

/** Comentários desta sessão: fechar a janela sem gerar não perde o texto. */
const comments = new Map<string, string>();

type Props = {
  base: Workspace;
  clientId: string;
  scope: string;
  period: Period;
  today: CalendarDay;
  saved: boolean;
  clientName?: string;
  dirty: boolean;
  onNotice: (text: string, kind: "success" | "error") => void;
  /** Abre o formulário do marketplace que falta lançar no mês. */
  onEnterMissing?: (marketplaceId: string) => void;
};

export function missingQuestion(
  missing: readonly OneSidedMarket[],
  period: Period,
): { title: string; description: string } {
  const { names, share } = oneSidedSummary(missing);
  const [sold, are] = missing.length === 1 ? ["vendeu", "está"] : ["venderam", "estão"];
  const month = ({ month }: Period) => monthLabel(month).toLowerCase();
  return {
    title: `Falta lançar ${names}`,
    description: `${names} ${sold} em ${month(previousPeriod(period))} (${share} do faturamento) e ${are} sem lançamento em ${month(period)}. As variações do PDF vão incluir essa falta.`,
  };
}

export function MonthlyReportButton({
  base,
  clientId,
  scope,
  period,
  today,
  saved,
  dirty,
  clientName,
  onNotice,
  onEnterMissing,
}: Props) {
  const pdf = usePerformancePdf();
  const { ask, dialog } = useConfirm();
  const help = useId();
  const [commenting, setCommenting] = useState(false);
  const commentKey = `${clientId}/${scope}/${periodKey(period)}`;
  const missing = missingMarkets(base, clientId, period);

  function closeComment(comment: string) {
    comments.set(commentKey, comment);
    setCommenting(false);
  }
  async function generate(comment: string) {
    closeComment(comment);
    const result = await pdf.generate(base, clientId, scope, { kind: "month", period, comment }, today);
    if (result) onNotice(result.text, result.error ? "error" : "success");
  }
  function start() {
    const [first] = missing;
    if (scope !== GENERAL || !first) {
      setCommenting(true);
      return;
    }
    const question = missingQuestion(missing, period);
    // As duas respostas esperam a janela fechar: o botão fica desativado e não receberia o foco de volta.
    const anyway = { label: "Gerar assim mesmo", action: () => void requestAnimationFrame(() => setCommenting(true)) };
    if (!onEnterMissing) {
      ask({ ...question, ...anyway });
      return;
    }
    ask({
      ...question,
      label: "Lançar agora",
      alternative: anyway,
      action: () => {
        onEnterMissing(first.id);
        requestAnimationFrame(() => document.getElementById("campo-pares")?.focus());
      },
    });
  }

  return (
    <>
      <button
        type="button"
        className="btn-secondary btn-compact"
        disabled={!saved || dirty || pdf.busy}
        aria-busy={pdf.busy}
        aria-label={clientName ? `PDF do mês de ${clientName}` : undefined}
        aria-describedby={help}
        onClick={start}
      >
        {pdf.busy ? "Gerando PDF…" : "PDF do mês"}
      </button>
      <span id={help} className="sr-only">
        Relatório do mês e marketplace selecionados, apenas com valores salvos. Na Visão geral, reúne todos os
        marketplaces do cliente. Salve as alterações antes de gerar.
      </span>
      {commenting && (
        <MonthlyPdfDialog
          initial={comments.get(commentKey) ?? ""}
          onGenerate={comment => void generate(comment)}
          onClose={closeComment}
        />
      )}
      {missing.length > 0 && <ConfirmDialog {...dialog} />}
    </>
  );
}
