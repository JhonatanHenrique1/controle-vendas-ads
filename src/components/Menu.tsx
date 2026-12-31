import { useEffect, useRef, type ReactNode } from "react";

type Props = { id?: string; label: string; text?: ReactNode; className?: string; children: ReactNode };

/** Botões menos usados, guardados atrás de um só. Escolher, Esc ou clicar fora fecha. */
export function Menu({ id, label, text = label, className = "btn-secondary btn-compact", children }: Props) {
  const ref = useRef<HTMLDetailsElement>(null);
  const close = (focus: boolean) => {
    if (!ref.current?.open) return;
    ref.current.open = false;
    if (focus) ref.current.querySelector("summary")?.focus();
  };
  useEffect(() => {
    const outside = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, []);
  return (
    <details
      ref={ref}
      className="menu"
      onToggle={event => {
        // Em janela estreita o botão pode estar à esquerda: abre para o lado que cabe.
        const items = event.currentTarget.querySelector<HTMLElement>(".menu__items")!;
        items.classList.remove("menu__items--start");
        if (items.getBoundingClientRect().left < 0) items.classList.add("menu__items--start");
      }}
      onKeyDown={event => {
        if (event.key === "Escape") close(true);
      }}
    >
      <summary id={id} className={className} aria-label={label}>
        {text}
      </summary>
      {/* Na captura: o menu fecha e o foco volta ao botão antes de a ação abrir uma janela. */}
      <div
        className="menu__items"
        onClickCapture={event => {
          if ((event.target as HTMLElement).closest("button")) close(true);
        }}
      >
        {children}
      </div>
    </details>
  );
}
