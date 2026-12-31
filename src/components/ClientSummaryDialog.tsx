import { useEffect, useRef, useState } from "react";
import { clientSummary, profitLine, textToCopy, withProfitLine } from "../domain/clientSummary";
import type { Workspace } from "../domain/marketplace";
import type { CalendarDay, Period } from "../domain/period";
import { copyText } from "../ui/copyText";
import { clientEstimate } from "../ui/homeProfit";
import { loadPricingClients } from "../ui/pricingSamples";
import { summaryDiagnosis } from "../ui/summaryDiagnosis";
import { useModalDialog } from "../ui/useModalDialog";
import { ActionNote } from "./ActionNote";

type Props = {
  base: Workspace;
  clientId: string;
  period: Period;
  today: CalendarDay;
  dirty: boolean;
  onClose: () => void;
  onPrices: () => void;
};

/** Texto do mês para o cliente. A pessoa revisa e copia; o programa não envia nada. */
export function ClientSummaryDialog({ base, clientId, period, today, dirty, onClose, onPrices }: Props) {
  const ref = useModalDialog();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() =>
    clientSummary(base, clientId, period, today, summaryDiagnosis(base, clientId, period, today)),
  );
  // O lucro só entra se a pessoa marcar: é uma estimativa e nem todo cliente deve recebê-la.
  const [profit, setProfit] = useState<string | null>(null);
  const [withProfit, setWithProfit] = useState(false);
  useEffect(() => {
    let alive = true;
    loadPricingClients()
      .then(pricing => {
        const cents = clientEstimate(base, clientId, period, pricing).estimate?.cents;
        if (alive && cents !== undefined) setProfit(profitLine(cents));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [base, clientId, period]);
  const [status, setStatus] = useState("");
  // O cursor já começa no próximo passo, a única parte que falta escrever.
  useEffect(() => {
    const length = field.current!.value.length;
    field.current!.focus();
    field.current!.setSelectionRange(length, length);
  }, []);

  async function copy() {
    const copied = await copyText(textToCopy(text), field.current);
    setStatus(copied ? "Copiado. Cole na conversa." : "Não foi possível copiar. Selecione o texto e use Ctrl+C.");
  }

  return (
    <dialog
      ref={ref}
      className="dialog text-dialog"
      aria-labelledby="resumo-titulo"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="resumo-titulo" className="dialog-title">
        Resumo para WhatsApp
      </h2>
      <label className="dialog-text" htmlFor="resumo-texto">
        Revise, escreva o próximo passo e copie. Se ele ficar em branco, a linha não é copiada.
      </label>
      <textarea
        ref={field}
        id="resumo-texto"
        className="control"
        rows={22}
        value={text}
        onChange={event => {
          setText(event.target.value);
          setStatus("");
        }}
      />
      <label className="summary-option">
        <input
          type="checkbox"
          checked={withProfit}
          disabled={!profit}
          onChange={event => {
            setWithProfit(event.target.checked);
            setText(current => withProfitLine(current, profit!, event.target.checked));
            setStatus("");
          }}
        />
        <span>Incluir lucro estimado</span>
      </label>
      {!profit && (
        <ActionNote actions={[{ label: "Cadastrar preços", run: onPrices }]}>
          Sem preços vinculados para as vendas deste mês.
        </ActionNote>
      )}
      {dirty && <p className="form-hint">Há valores não salvos na tela do mês. Eles não entram no resumo.</p>}
      <p role="status" className="form-hint">
        {status}
      </p>
      <div className="dialog-actions">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Fechar
        </button>
        <button type="button" className="btn-primary" onClick={() => void copy()}>
          Copiar
        </button>
      </div>
    </dialog>
  );
}
