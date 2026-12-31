import { useCallback, useEffect, useRef, useState } from "react";

export type ToastKind = "success" | "error" | "info";
export type ToastAction = { readonly label: string; readonly run: () => void };
export type Toast = {
  readonly id: number;
  readonly kind: ToastKind;
  readonly text: string;
  readonly action?: ToastAction | undefined;
};

/** Erro fica até a pessoa fechar; aviso com botão fica mais tempo, para dar tempo de usá-lo. */
export const toastDuration = (toast: Toast): number | null =>
  toast.kind === "error" ? null : toast.action ? 20_000 : 7_000;

export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);
  const sequence = useRef(0);
  const show = useCallback(
    (text: string, kind: ToastKind = "info", action?: ToastAction) =>
      setToast({ id: ++sequence.current, text, kind, action }),
    [],
  );
  const dismiss = useCallback(() => setToast(null), []);
  useEffect(() => {
    const duration = toast && toastDuration(toast);
    if (!duration) return;
    const timer = window.setTimeout(dismiss, duration);
    return () => window.clearTimeout(timer);
  }, [toast, dismiss]);
  return { toast, show, dismiss };
}
