import { useId, useState } from "react";
import { useModalDialog } from "../ui/useModalDialog";

import { COMMENT_LIMIT, readPdfComments, writePdfComments, type PdfComment } from "../ui/pdfComments";

type Props = { initial: string; onGenerate: (comment: string) => void; onClose: (comment: string) => void };

/** Comentário opcional que sai no PDF do mês. */
export function MonthlyPdfDialog({ initial, onGenerate, onClose }: Props) {
  const ref = useModalDialog();
  const [comment, setComment] = useState(initial);
  const [templates, setTemplates] = useState(() => readPdfComments(localStorage));
  const [name, setName] = useState("");
  const [feedback, setFeedback] = useState("");
  const id = useId();
  function save(next: PdfComment[]) {
    if (writePdfComments(localStorage, next)) {
      setTemplates(next);
      setFeedback("Biblioteca atualizada.");
    } else setFeedback("Não foi possível guardar a biblioteca neste computador.");
  }
  function saveTemplate() {
    const item = { name: name.trim(), text: comment.trim() };
    const index = templates.findIndex(template => template.name === item.name);
    save(index < 0 ? [...templates, item] : templates.map((template, i) => (i === index ? item : template)));
  }
  return (
    <dialog
      ref={ref}
      className="dialog text-dialog"
      aria-labelledby={id}
      onCancel={event => {
        event.preventDefault();
        onClose(comment);
      }}
    >
      <h2 id={id} className="dialog-title">
        PDF do mês
      </h2>
      <label className="dialog-text" htmlFor={`${id}-comment`}>
        Seu comentário para o cliente (opcional). Ele sai no relatório.
      </label>
      <textarea
        id={`${id}-comment`}
        className="control"
        rows={6}
        maxLength={COMMENT_LIMIT}
        placeholder="Ex.: o que explica o resultado e o que vem no próximo mês."
        value={comment}
        onChange={event => setComment(event.target.value)}
      />
      <details className="pdf-templates">
        <summary>Comentários prontos</summary>
        <div className="pdf-templates__choices">
          {templates.map(template => (
            <button
              key={template.name}
              type="button"
              className="btn-secondary btn-compact"
              onClick={() => {
                setName(template.name);
                const combined = [comment.trimEnd(), template.text].filter(Boolean).join("\n\n");
                if (combined.length > COMMENT_LIMIT)
                  setFeedback("O comentário completo ultrapassaria 1.200 caracteres.");
                else {
                  setComment(combined);
                  setFeedback("");
                }
              }}
            >
              {template.name}
            </button>
          ))}
        </div>
        <label>
          Nome do modelo
          <input className="control" value={name} maxLength={60} onChange={event => setName(event.target.value)} />
        </label>
        <div className="pdf-templates__choices">
          <button
            type="button"
            className="btn-secondary"
            disabled={!name.trim() || !comment.trim()}
            onClick={saveTemplate}
          >
            {templates.some(template => template.name === name.trim())
              ? "Atualizar modelo com o comentário"
              : "Guardar comentário como modelo"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={!templates.some(template => template.name === name.trim())}
            onClick={() => save(templates.filter(template => template.name !== name.trim()))}
          >
            Remover modelo
          </button>
        </div>
        <p role="status">{feedback}</p>
      </details>
      <div className="dialog-actions">
        <button type="button" className="btn-secondary" onClick={() => onClose(comment)}>
          Cancelar
        </button>
        <button type="button" className="btn-primary" onClick={() => onGenerate(comment.trim())}>
          Gerar PDF
        </button>
      </div>
    </dialog>
  );
}
