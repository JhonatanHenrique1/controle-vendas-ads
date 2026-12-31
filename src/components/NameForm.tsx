import { useEffect, useRef, useState, type FormEvent } from "react";

type Props = {
  id: string;
  label: string;
  initial?: string;
  maxLength: number;
  placeholder?: string;
  submitLabel: string;
  /** `done` fecha o formulário e só é chamado depois de gravar: até lá o nome digitado fica no campo. */
  onSubmit: (name: string, done: () => void) => void;
  onClose: () => void;
};

/** Nome de cliente ou de marketplace, para cadastrar ou renomear. */
export function NameForm({ id, label, initial = "", maxLength, placeholder, submitLabel, onSubmit, onClose }: Props) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > maxLength) {
      setError(`Informe um nome de 1 a ${maxLength} caracteres.`);
      input.current?.focus();
      return;
    }
    if (trimmed === initial) {
      onClose();
      return;
    }
    onSubmit(trimmed, onClose);
  }

  return (
    <form
      id={id}
      className="client-create"
      noValidate
      onSubmit={submit}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="field client-name-field">
        <label className="field-label" htmlFor={`${id}-nome`}>
          {label}
        </label>
        <input
          ref={input}
          id={`${id}-nome`}
          className="control"
          type="text"
          autoComplete="off"
          required
          maxLength={maxLength}
          placeholder={placeholder}
          value={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-erro` : undefined}
          onChange={event => {
            setName(event.target.value);
            setError(null);
          }}
        />
        {error && (
          <p id={`${id}-erro`} className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="client-create-actions">
        <button type="submit" className="btn-primary">
          {submitLabel}
        </button>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
