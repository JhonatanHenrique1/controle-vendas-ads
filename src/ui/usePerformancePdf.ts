import { useRef, useState } from "react";
import type { AnnualOptions } from "../domain/annualReport";
import { buildPerformanceReport, reportFilePeriod } from "../domain/performanceReport";
import type { Workspace } from "../domain/marketplace";
import type { CalendarDay, Period } from "../domain/period";
import { downloadBlob } from "./download";
import { reportFileName } from "./fileName";

/** O relatório do ano exige a escolha do que entra: sem ela, o arquivo sairia com o que a pessoa desmarcou. */
export type PdfRequest =
  { kind: "month"; period: Period; comment: string } | { kind: "year"; year: number; options: AnnualOptions };

export async function preparePdf(
  base: Workspace,
  clientId: string,
  scope: string,
  mode: PdfRequest,
  today: CalendarDay,
) {
  const report = buildPerformanceReport(base, clientId, scope, mode, today);
  const pdf =
    mode.kind === "year"
      ? (await import("../reports/annualPdf")).createAnnualPdf(report, mode.options)
      : (await import("../reports/performancePdf")).createPerformancePdf(report, mode.comment);
  const name = reportFileName({
    kind: mode.kind,
    client: report.clientName,
    scope: report.general ? null : report.scopeName,
    period: reportFilePeriod(report),
  });
  return { name, pdf };
}

export function usePerformancePdf() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  async function generate(base: Workspace, clientId: string, scope: string, mode: PdfRequest, today: CalendarDay) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const { name, pdf } = await preparePdf(base, clientId, scope, mode, today);
      downloadBlob(name, pdf);
      const result = { text: "Relatório PDF preparado. Confira o arquivo nos downloads.", error: false };
      setFeedback(result);
      return result;
    } catch (error) {
      const result = {
        text:
          error instanceof Error
            ? error.message
            : "Não foi possível gerar o PDF. Tente novamente. Nenhum lançamento foi alterado.",
        error: true,
      };
      setFeedback(result);
      return result;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { generate, busy, feedback, clear: () => setFeedback(null) };
}
