import { invoke, isTauri } from "@tauri-apps/api/core";
import { useId, useMemo, useRef, useState } from "react";
import { GENERAL, type Workspace } from "../domain/marketplace";
import { monthLabel, type CalendarDay, type Period } from "../domain/period";
import { reviewMonthlyPdfs } from "../ui/batchPdf";
import { useModalDialog } from "../ui/useModalDialog";
import { preparePdf } from "../ui/usePerformancePdf";

type Props = { base: Workspace; period: Period; today: CalendarDay };
type Outcome = { name: string; message: string; kind: "saved" | "error" | "skipped" };
type NativeResult = { Ok: string } | { Err: string };

export function BatchPdfButton(props: Props) {
  const [open, setOpen] = useState(false);
  if (!isTauri()) return null;
  return (
    <>
      <button
        type="button"
        className="btn-secondary btn-compact"
        disabled={!props.base.clients.length}
        onClick={() => setOpen(true)}
      >
        Gerar PDFs de todos os clientes
      </button>
      {open && <BatchPdfDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function BatchPdfDialog({ base, period, today, onClose }: Props & { onClose: () => void }) {
  const dialog = useModalDialog();
  const title = useId();
  const review = useMemo(() => reviewMonthlyPdfs(base, period, today), [base, period, today]);
  const [selected, setSelected] = useState(
    () => new Set(review.filter(row => row.status !== "empty").map(row => row.client.id)),
  );
  const [status, setStatus] = useState("");
  const [results, setResults] = useState<Outcome[] | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function generate() {
    if (lock.current || !selected.size) return;
    lock.current = true;
    setBusy(true);
    setResults(null);
    const completed: Outcome[] = [],
      files: [string, number[]][] = [],
      names: string[] = [];
    try {
      let done = 0;
      for (const { client, status: rowStatus } of review) {
        if (!selected.has(client.id)) {
          completed.push({
            name: client.name,
            kind: "skipped",
            message: rowStatus === "empty" ? "Sem lançamento" : "Fora da seleção",
          });
          continue;
        }
        setStatus(`Preparando PDF ${++done} de ${selected.size}…`);
        try {
          const { name, pdf } = await preparePdf(
            base,
            client.id,
            GENERAL,
            { kind: "month", period, comment: "" },
            today,
          );
          files.push([name, Array.from(new Uint8Array(await pdf.arrayBuffer()))]);
          names.push(client.name);
        } catch {
          completed.push({ name: client.name, kind: "error", message: "Não foi possível preparar o PDF" });
        }
      }
      if (files.length) {
        setStatus("Escolha a pasta de destino no Windows.");
        const saved = await invoke<NativeResult[] | null>("export_monthly_pdfs", { files });
        if (saved === null) {
          setStatus("Escolha da pasta cancelada. A seleção foi mantida.");
          return;
        }
        for (const [index, outcome] of saved.entries()) {
          completed.push(
            "Ok" in outcome
              ? { name: names[index]!, kind: "saved", message: outcome.Ok }
              : { name: names[index]!, kind: "error", message: outcome.Err },
          );
        }
      }
      setResults(completed);
      setStatus(`${completed.filter(row => row.kind === "saved").length} de ${selected.size} PDFs gravados.`);
    } catch (error) {
      setStatus(
        typeof error === "string" ? error : "Não foi possível exportar o lote. Confira a pasta e tente novamente.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="dialog pdf-batch"
      aria-labelledby={title}
      onCancel={event => {
        event.preventDefault();
        if (!lock.current) onClose();
      }}
    >
      <h2 id={title} className="dialog-title">
        PDFs de {monthLabel(period.month)} de {period.year}
      </h2>
      <p className="dialog-text">
        Revise os lançamentos e selecione os clientes. Os PDFs em lote usam os dados salvos do mês e saem sem comentário
        individual.
      </p>
      <ul className="pdf-batch__list">
        {review.map(({ client, status: rowStatus, detail }) => (
          <li key={client.id}>
            <label>
              <input
                type="checkbox"
                disabled={busy || rowStatus === "empty"}
                checked={selected.has(client.id)}
                onChange={event => {
                  const checked = event.target.checked;
                  setSelected(current => {
                    const next = new Set(current);
                    if (checked) next.add(client.id);
                    else next.delete(client.id);
                    return next;
                  });
                }}
              />
              <strong>{client.name}</strong>{" "}
              <small>
                {rowStatus === "partial" ? "Revisar · " : ""}
                {detail}
              </small>
            </label>
          </li>
        ))}
      </ul>
      <p role="status">{status}</p>
      {results && (
        <ul className="pdf-batch__list" aria-label="Resultado da exportação">
          {results.map((row, index) => (
            <li key={index}>
              <strong>{row.name}</strong> ·{" "}
              {row.kind === "saved" ? "Gravado" : row.kind === "error" ? "Falha" : "Ignorado"} · {row.message}
            </li>
          ))}
        </ul>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
          Fechar
        </button>
        <button type="button" className="btn-primary" disabled={busy || !selected.size} onClick={() => void generate()}>
          Escolher pasta e gerar ({selected.size})
        </button>
      </div>
    </dialog>
  );
}
