import { useEffect, useId, useRef } from "react";

type Props = {
  open: boolean;
  title: string;
  description: string;
  cancelLabel: string;
  confirmLabel: string;
  danger?: boolean;
  /** Pergunta de conferência: voltar é o caminho seguro e confirmar pede atenção. */
  caution?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  /** Segunda resposta possível, quando a pergunta não é só sim ou não. */
  alternative?: { label: string; onChoose: () => void } | undefined;
  /** Elemento que recebe o foco se o botão que abriu o diálogo deixar de existir. */
  fallbackFocusId?: string;
};

/** Diálogo modal nativo: prende o foco, fecha com Esc e devolve o foco ao fechar. */
export function ConfirmDialog(props: Props) {
  const titleId = useId(),
    descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<Element | null>(null);
  const fallbackRef = useRef(props.fallbackFocusId);
  fallbackRef.current = props.fallbackFocusId;
  const { open } = props;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      openerRef.current = document.activeElement;
      dialog.showModal();
      cancelRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
      const opener = openerRef.current;
      // A ação pode ter removido ou desativado o botão (ex.: a linha excluída). Sem ele, o foco iria ao topo.
      requestAnimationFrame(() => {
        if (opener?.isConnected && !opener.matches(":disabled") && document.activeElement !== document.body) return;
        const target =
          (fallbackRef.current && document.getElementById(fallbackRef.current)) ||
          document.querySelector<HTMLElement>("main");
        target?.focus();
      });
    }
  }, [open]);

  // Uma pergunta logo depois da outra usa a mesma janela: o foco volta ao botão que não altera nada.
  useEffect(() => {
    if (dialogRef.current?.open) cancelRef.current?.focus();
  }, [props.title]);

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={event => {
        event.preventDefault();
        props.onCancel();
      }}
    >
      <h2 id={titleId} className="dialog-title">
        {props.title}
      </h2>
      <p id={descriptionId} className="dialog-text">
        {props.description}
      </p>
      <div className="dialog-actions">
        <button
          ref={cancelRef}
          type="button"
          className={props.caution ? "btn-primary dialog-safe" : "btn-secondary"}
          onClick={props.onCancel}
        >
          {props.cancelLabel}
        </button>
        {props.alternative && (
          <button type="button" className="btn-secondary" onClick={props.alternative.onChoose}>
            {props.alternative.label}
          </button>
        )}
        <button
          type="button"
          className={props.danger ? "btn-danger" : props.caution ? "btn-caution" : "btn-secondary"}
          onClick={props.onConfirm}
        >
          {props.confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
