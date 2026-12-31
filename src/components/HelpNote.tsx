import { useId, useState, type ReactNode } from "react";
import { HelpIcon } from "./Icons";

type Props = {
  /** O que a ajuda explica; é o nome do botão para quem usa leitor de tela. */
  label: string;
  /** Use quando um campo cita o texto em aria-describedby. */
  id?: string;
  defaultOpen?: boolean;
  children: ReactNode;
};

/**
 * Explicação que só ocupa a tela quando pedida: um "?" ao lado do título e o texto logo abaixo.
 * O pai deve ser uma linha `.help-row`, para o texto aberto cair na linha seguinte.
 */
export function HelpNote({ label, id, defaultOpen = false, children }: Props) {
  const ownId = useId();
  const textId = id ?? ownId;
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <button
        type="button"
        className="help-toggle"
        aria-expanded={open}
        aria-controls={textId}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => {
          if (event.key === "Escape" && open) {
            event.stopPropagation();
            setOpen(false);
          }
        }}
      >
        <HelpIcon />
        <span className="sr-only">{label}</span>
      </button>
      <p id={textId} className="help-note__text" hidden={!open}>
        {children}
      </p>
    </>
  );
}
