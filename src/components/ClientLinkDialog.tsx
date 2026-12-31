import { useId, useRef, useState } from "react";
import { reviewClientLinks, pricingIdFor } from "../domain/clientIdentity";
import type { Workspace } from "../domain/marketplace";
import { readPricingStore } from "../storage/clientMigration";
import { applyClientLinks } from "../ui/clientCatalogBridge";
import { PRICING_KEY, readLinks } from "../ui/pricingSamples";
import { useModalDialog } from "../ui/useModalDialog";

function loadReview(base: Workspace) {
  try {
    const raw = localStorage.getItem(PRICING_KEY);
    const pricing = raw === null ? [] : readPricingStore(raw).clients;
    return { rows: reviewClientLinks(base, pricing, readLinks()), error: "" };
  } catch {
    return {
      rows: [],
      error: "O histórico do Precificador está ilegível ou indisponível. Nenhum vínculo foi alterado.",
    };
  }
}

export function ClientLinkDialog({ base, onClose }: { base: Workspace; onClose: () => void }) {
  const id = useId();
  const dialog = useModalDialog();
  const [initial] = useState(base);
  const [{ rows, error }] = useState(() => loadReview(base));
  const [choices, setChoices] = useState(
    () => new Map(rows.map(row => [row.client.id, row.linked ?? row.suggestion ?? ""])),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(error);
  const lock = useRef(false);

  async function save() {
    if (lock.current || error) return;
    lock.current = true;
    setBusy(true);
    setProblem("");
    try {
      await applyClientLinks(Object.fromEntries([...choices].filter(([, value]) => value)), initial);
      onClose();
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : "Não foi possível salvar os vínculos.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="dialog pdf-batch"
      aria-labelledby={id}
      onCancel={event => {
        event.preventDefault();
        if (!lock.current) onClose();
      }}
    >
      <h2 id={id} className="dialog-title">
        Cadastro de clientes
      </h2>
      <p className="dialog-text">
        Cada cliente de Vendas e Ads aparece no Precificador. Escolha uma planilha antiga para manter o histórico dessa
        operação. As sugestões de nome equivalente e os vínculos anteriores precisam da sua confirmação.
      </p>
      <ul className="pdf-batch__list">
        {rows.map(({ client, linked, suggestion, available, conflict }) => {
          const value = choices.get(client.id) ?? "";
          const automatic = pricingIdFor(client.id);
          return (
            <li key={client.id}>
              <label>
                <strong>{client.name}</strong>{" "}
                <select
                  className="control"
                  value={value}
                  disabled={busy}
                  onChange={event => {
                    const option = event.target.value;
                    setChoices(old => new Map(old).set(client.id, option));
                  }}
                >
                  <option value="">Usar a planilha do cadastro unificado</option>
                  {value && !available.some(p => p.id === value) && (
                    <option value={value}>Vínculo sem histórico disponível</option>
                  )}
                  {available
                    .filter(p => p.id !== automatic)
                    .map(p => (
                      <option
                        key={p.id}
                        value={p.id}
                        disabled={[...choices].some(([owner, chosen]) => owner !== client.id && p.id === chosen)}
                      >
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              {!linked && suggestion && <small> Sugestão para revisão</small>}
              {conflict && <small> Confira a correspondência. Nenhuma associação foi escolhida automaticamente.</small>}
            </li>
          );
        })}
      </ul>
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="btn-primary" disabled={busy || Boolean(error)} onClick={() => void save()}>
          {busy ? "Guardando cópias…" : "Confirmar vínculos"}
        </button>
      </div>
    </dialog>
  );
}
