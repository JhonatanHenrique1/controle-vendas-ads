import type { Client } from "../domain/client";

/** Valor da opção que soma tudo; os ids de cliente são gerados e nunca são só um asterisco. */
const ALL = "*";

type Props = {
  clients: readonly Client[];
  value: string | null;
  /** Marca "Todas as lojas" no lugar de um cliente. */
  all?: boolean;
  /** Troca o rótulo e a primeira opção onde escolher um cliente muda de tela. */
  action?: string;
  disabled?: boolean;
  onClient: (id: string) => void;
  onAll: () => void;
};

export function ClientSelect({ clients, value, all = false, action, disabled = false, onClient, onAll }: Props) {
  return (
    <div className="client-select">
      <label className="sr-only" htmlFor="cliente-ativo">
        {action ?? "Cliente ativo"}
      </label>
      <select
        id="cliente-ativo"
        className="control"
        value={all ? ALL : (value ?? "")}
        disabled={disabled || clients.length === 0}
        onChange={event => (event.target.value === ALL ? onAll() : onClient(event.target.value))}
        title={all ? undefined : clients.find(client => client.id === value)?.name}
      >
        {clients.length === 0 ? (
          <option value="">Nenhum cliente</option>
        ) : (
          <option value={ALL}>{action ?? "Todas as lojas"}</option>
        )}
        {clients.map(client => (
          <option key={client.id} value={client.id}>
            {client.name}
          </option>
        ))}
      </select>
    </div>
  );
}
