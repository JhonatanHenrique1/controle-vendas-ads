import { useEffect, useState } from "react";
import { copyText } from "../ui/copyText";

/** Tempo da confirmação no próprio botão. */
const FEEDBACK_MS = 1500;
const LABEL = { idle: "Copiar", copied: "✓ Copiado", failed: "Não copiou" } as const;

/** O que o gráfico mostra, em uma frase pronta para colar numa conversa. */
export function TrendInsight({ text }: { text: string }) {
  const [state, setState] = useState<keyof typeof LABEL>("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <div className="trend-insight">
      <p>{text}</p>
      {/* Espaços comuns no lugar dos fixos: a frase quebra linha em qualquer conversa. */}
      <button
        type="button"
        className="btn-ghost trend-insight__copy"
        aria-live="polite"
        onClick={async () => setState((await copyText(text.replace(/\u00a0/g, " "), null)) ? "copied" : "failed")}
      >
        {LABEL[state]}
      </button>
    </div>
  );
}
