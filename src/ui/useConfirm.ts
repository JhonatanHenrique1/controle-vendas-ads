import { useCallback, useRef, useState } from "react";

export type Confirmation = {
  readonly title: string;
  readonly description: string;
  readonly label: string;
  readonly action: () => void;
  readonly danger?: boolean;
  readonly caution?: boolean;
  readonly cancelLabel?: string;
  readonly alternative?: { readonly label: string; readonly action: () => void };
  /** Elemento que recebe o foco se o botão que abriu a pergunta deixar de existir. */
  readonly focusAfter?: string;
};

/** Uma pergunta por vez. Devolve o que o ConfirmDialog precisa, com o texto mantido enquanto ele fecha. */
export function useConfirm() {
  const [pending, setPending] = useState<Confirmation | null>(null);
  const last = useRef<Confirmation | null>(null);
  if (pending) last.current = pending;
  const shown = pending ?? last.current;
  const answer = (action: (() => void) | undefined) => () => {
    setPending(null);
    action?.();
  };
  const ask = useCallback((question: Confirmation) => setPending(question), []);
  return {
    ask,
    dialog: {
      open: pending !== null,
      title: shown?.title ?? "Confirmar ação",
      description: shown?.description ?? "",
      cancelLabel: shown?.cancelLabel ?? "Cancelar",
      confirmLabel: shown?.label ?? "Confirmar",
      danger: shown?.danger ?? false,
      caution: shown?.caution ?? false,
      fallbackFocusId: shown?.focusAfter,
      alternative: shown?.alternative && {
        label: shown.alternative.label,
        onChoose: answer(pending?.alternative?.action),
      },
      onCancel: answer(undefined),
      onConfirm: answer(pending?.action),
    },
  };
}
