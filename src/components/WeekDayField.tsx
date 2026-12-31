import { useRef, useState } from "react";
import { isIsoDay } from "../domain/weekly";

/** Dia que deve ser aberto: o texto pela metade ("0002-12-15"), vazio ou já aberto não muda nada. */
export const dayToOpen = (text: string | null, day: string): string | null =>
  text !== null && text !== day && isIsoDay(text) ? text : null;
/** Teclas que mexem em uma parte da data. O calendário altera o campo sem passar por elas. */
export const editsDatePart = (key: string, altKey: boolean): boolean =>
  /^(\d|Backspace|Delete)$/.test(key) || (!altKey && (key === "ArrowUp" || key === "ArrowDown"));

/** Enquanto se digita, a data passa por outros dias e anos: ela só vale com Enter ou ao sair do campo. */
export function WeekDayField({ day, onChoose }: { day: string; onChoose: (day: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const typing = useRef(false);
  function finish(value: string | null) {
    typing.current = false;
    setText(null);
    const next = dayToOpen(value, day);
    if (next !== null) onChoose(next);
  }
  return (
    <input
      id="semana-data"
      type="date"
      className="control"
      min="1900-01-01"
      max="2200-12-31"
      value={text ?? day}
      onPointerDown={() => {
        typing.current = false;
      }}
      onKeyDown={e => {
        typing.current = editsDatePart(e.key, e.altKey);
        if (e.key !== "Enter" || text === null) return;
        // Sem isto, o mesmo Enter já responderia à pergunta sobre descartar o rascunho.
        e.preventDefault();
        finish(text);
      }}
      onChange={e => {
        if (typing.current) setText(e.target.value);
        else finish(e.target.value);
      }}
      onBlur={() => finish(text)}
    />
  );
}
