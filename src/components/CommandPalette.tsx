import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { findCommands, type Command } from "../ui/commands";
import { useModalDialog } from "../ui/useModalDialog";

/** Ctrl+K: vai a um cliente, a uma área ou a uma ação digitando parte do nome. */
export function CommandPalette({ commands, onClose }: { commands: readonly Command[]; onClose: () => void }) {
  const ref = useModalDialog();
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState(0);
  const found = useMemo(() => findCommands(commands, query), [commands, query]);
  const current = found[Math.min(position, found.length - 1)];
  const grouped = query.trim() === "";

  useEffect(() => {
    list.current?.querySelector("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
  }, [current]);

  function run(command: Command) {
    onClose();
    // Depois de a janela fechar e devolver o foco, para o destino ficar com ele.
    requestAnimationFrame(() => command.run());
  }

  function move(event: KeyboardEvent) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (current) run(current);
      return;
    }
    if (found.length === 0) return;
    const at = Math.min(position, found.length - 1);
    if (event.key === "ArrowDown") setPosition((at + 1) % found.length);
    else if (event.key === "ArrowUp") setPosition((at - 1 + found.length) % found.length);
    else return;
    event.preventDefault();
  }

  return (
    <dialog
      ref={ref}
      className="dialog palette"
      aria-label="Ir para um cliente, uma área ou uma ação"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => event.target === event.currentTarget && onClose()}
    >
      <div className="palette__box">
        <input
          className="control palette__input"
          type="text"
          role="combobox"
          aria-label="Buscar cliente, área ou ação"
          aria-expanded="true"
          aria-controls="paleta-lista"
          aria-autocomplete="list"
          aria-activedescendant={current ? `paleta-${current.id}` : undefined}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          placeholder="Cliente, área ou ação"
          value={query}
          onChange={event => {
            setQuery(event.target.value);
            setPosition(0);
          }}
          onKeyDown={move}
        />
        <ul ref={list} id="paleta-lista" className="palette__list" role="listbox" aria-label="Resultados">
          {found.map((command, index) => (
            <li key={command.id} role="presentation">
              {grouped && command.group !== found[index - 1]?.group && (
                <p className="palette__group" aria-hidden="true">
                  {command.group}
                </p>
              )}
              <div
                id={`paleta-${command.id}`}
                role="option"
                aria-selected={command === current}
                className="palette__option"
                onMouseMove={() => index !== position && setPosition(index)}
                onClick={() => run(command)}
              >
                <span className="palette__label">{command.label}</span>
                {command.hint && <span className="palette__hint">{command.hint}</span>}
              </div>
            </li>
          ))}
        </ul>
        {found.length === 0 && (
          <p className="palette__empty" role="status">
            Nada encontrado para “{query.trim()}”.
          </p>
        )}
        <p className="palette__keys">
          <kbd>↑</kbd> <kbd>↓</kbd> escolher <kbd>Enter</kbd> abrir <kbd>Esc</kbd> fechar
        </p>
      </div>
    </dialog>
  );
}
