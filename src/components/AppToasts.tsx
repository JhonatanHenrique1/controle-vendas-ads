import { useEffect, useRef } from "react";
import { atPageEnd, behindToastBand, toastSpace } from "../ui/toastSpace";
import type { Toast } from "../ui/useToast";

function Message({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  return (
    <p key={toast.id} className={`notice notice--${toast.kind}`}>
      {toast.text}
      {toast.action && (
        <button
          type="button"
          className="notice-button"
          onClick={() => {
            onDismiss();
            toast.action!.run();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className="notice-button" aria-label="Fechar aviso" onClick={onDismiss}>
        Fechar
      </button>
    </p>
  );
}

/** Duas regiões fixas: trocar o role junto com o texto faz leitores de tela calarem o aviso. */
export function AppToasts({ toast, onDismiss }: { toast: Toast | null; onDismiss: () => void }) {
  const error = toast?.kind === "error";
  const alert = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  // A página reserva no fim a altura da faixa do aviso (--toast-space, usada em app.css), para o último
  // conteúdo poder subir para cima dela. Quem estava no fim da página continua no fim, e o campo ou
  // botão em uso não some atrás da faixa.
  useEffect(() => {
    const bands = [alert.current, status.current].filter(band => band !== null);
    const root = document.documentElement;
    const page = document.scrollingElement ?? root;
    const reserve = () => {
      const wasAtEnd = atPageEnd(page);
      const space = toastSpace(bands.map(band => band.getBoundingClientRect().height));
      if (space === 0) {
        root.style.removeProperty("--toast-space");
        return;
      }
      root.style.setProperty("--toast-space", `${space}px`);
      const focused = document.activeElement;
      if (wasAtEnd) page.scrollTop = page.scrollHeight;
      else if (
        focused instanceof HTMLElement &&
        !bands.some(band => band.contains(focused)) &&
        behindToastBand(focused.getBoundingClientRect(), root.clientHeight, space)
      )
        focused.scrollIntoView({ block: "nearest" });
    };
    const observer = new ResizeObserver(reserve);
    bands.forEach(band => observer.observe(band));
    return () => {
      observer.disconnect();
      root.style.removeProperty("--toast-space");
    };
  }, []);
  return (
    <>
      <div ref={alert} className="app-toast" role="alert" aria-atomic="true">
        {toast && error && <Message toast={toast} onDismiss={onDismiss} />}
      </div>
      <div ref={status} className="app-toast" role="status" aria-atomic="true">
        {toast && !error && <Message toast={toast} onDismiss={onDismiss} />}
      </div>
    </>
  );
}
