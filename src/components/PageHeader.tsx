import { useRef, useState } from "react";
import type { Client } from "../domain/client";
import { areaRole } from "../ui/areaRoles";
import { ClientSelect } from "./ClientSelect";
import { PlusIcon } from "./Icons";
import { Menu } from "./Menu";
import { NameForm } from "./NameForm";

type Props = {
  clients: readonly Client[];
  activeClientId: string | null;
  onClientChange: (id: string) => void;
  onAllStores: () => void;
  onAddClient: (name: string, done: () => void) => void;
  onRenameClient: (name: string, done: () => void) => void;
  onDeleteClient: () => void;
  disabled?: boolean;
};

export function PageHeader(props: Props) {
  const addRef = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<"new" | "rename" | null>(null);
  const activeClient = props.clients.find(client => client.id === props.activeClientId);
  const clientText = (action: string) =>
    activeClient ? `${action} cliente ${activeClient.name}` : `${action} cliente`;

  function close(opener: HTMLElement | null) {
    setEditing(null);
    opener?.focus();
  }

  return (
    <header className="page-header">
      <div className="header-main">
        <div className="page-heading">
          <h1 className="page-title">Controle de Vendas &amp; Ads Mensal</h1>
          <p className="page-role">{props.disabled ? "Armazenamento indisponível" : areaRole("vendas")}</p>
        </div>
        <div className="client-controls" role="group" aria-label="Gestão de clientes">
          <ClientSelect
            clients={props.clients}
            value={props.activeClientId}
            disabled={props.disabled ?? false}
            onClient={props.onClientChange}
            onAll={props.onAllStores}
          />
          <button
            ref={addRef}
            id="cadastrar-cliente"
            type="button"
            className="btn-secondary btn-compact client-add"
            aria-expanded={editing === "new"}
            aria-controls="novo-cliente"
            disabled={props.disabled}
            onClick={() => setEditing(editing === "new" ? null : "new")}
          >
            <PlusIcon /> Novo Cliente
          </button>
          <Menu id="mais-opcoes" label="Mais opções" text="Mais">
            <button
              type="button"
              disabled={props.disabled || !activeClient}
              aria-label={clientText("Renomear")}
              onClick={() => setEditing("rename")}
            >
              Renomear cliente
            </button>
            <button
              type="button"
              className="menu__danger"
              disabled={props.disabled || !activeClient}
              aria-label={clientText("Excluir")}
              onClick={props.onDeleteClient}
            >
              Excluir cliente
            </button>
          </Menu>
        </div>
      </div>
      {editing === "new" && (
        <NameForm
          id="novo-cliente"
          label="Nome do novo cliente"
          maxLength={80}
          placeholder="Ex.: Loja Centro"
          submitLabel="Adicionar cliente"
          onSubmit={props.onAddClient}
          onClose={() => close(addRef.current)}
        />
      )}
      {editing === "rename" && activeClient && (
        <NameForm
          key={activeClient.id}
          id="renomear-cliente"
          label={`Novo nome de ${activeClient.name}`}
          initial={activeClient.name}
          maxLength={80}
          submitLabel="Salvar nome"
          onSubmit={props.onRenameClient}
          onClose={() => close(document.getElementById("mais-opcoes"))}
        />
      )}
    </header>
  );
}
