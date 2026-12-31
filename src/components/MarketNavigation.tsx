import { useRef, useState, type ReactNode } from "react";
import { GENERAL, type Marketplace } from "../domain/marketplace";
import { PlusIcon } from "./Icons";
import { Menu } from "./Menu";
import { NameForm } from "./NameForm";

type Props = {
  markets: readonly Marketplace[];
  activeId: string;
  onSelect: (marketplaceId: string) => void;
  onAdd: (name: string, done: () => void) => void;
  onRename: (name: string, done: () => void) => void;
  onDelete: () => void;
  /** Relatórios e outras telas, ao lado do escopo. */
  actions: ReactNode;
};

/** Troca de marketplace do cliente aberto, com cadastro, novo nome e exclusão. */
export function MarketNavigation({ markets, activeId, onSelect, onAdd, onRename, onDelete, actions }: Props) {
  const [editing, setEditing] = useState<"new" | "rename" | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const channels = markets.filter(market => market.kind !== "legacy");
  const active = channels.find(market => market.id === activeId);

  function close(opener: HTMLElement | null) {
    setEditing(null);
    opener?.focus();
  }

  return (
    <section className="market-navigation" aria-label="Marketplaces do cliente">
      <div className="market-filters" role="group" aria-label="Visão por marketplace">
        {[{ id: GENERAL, name: "Visão geral" }, ...channels].map(market => (
          <button
            key={market.id}
            id={market.id === GENERAL ? "filtro-visao-geral" : undefined}
            type="button"
            className={`market-filter${activeId === market.id ? " is-active" : ""}`}
            aria-pressed={activeId === market.id}
            title={market.name}
            onClick={() => onSelect(market.id)}
          >
            {market.name}
          </button>
        ))}
        <button
          ref={addRef}
          id="cadastrar-marketplace"
          type="button"
          className="btn-link"
          aria-expanded={editing === "new"}
          aria-controls="novo-marketplace"
          onClick={() => setEditing(editing === "new" ? null : "new")}
        >
          <PlusIcon /> Marketplace
        </button>
      </div>
      {editing === "new" && (
        <NameForm
          id="novo-marketplace"
          label="Nome do marketplace"
          maxLength={40}
          submitLabel="Adicionar marketplace"
          onSubmit={onAdd}
          onClose={() => close(addRef.current)}
        />
      )}
      {editing === "rename" && active && (
        <NameForm
          key={active.id}
          id="renomear-marketplace"
          label={`Novo nome de ${active.name}`}
          initial={active.name}
          maxLength={40}
          submitLabel="Salvar nome"
          onSubmit={onRename}
          onClose={() => close(document.getElementById("opcoes-marketplace"))}
        />
      )}
      <div className="market-scope-line">
        <div className="summary-actions">
          {actions}
          {active && (
            <Menu id="opcoes-marketplace" label={`Opções de ${active.name}`} text="Opções">
              <button type="button" onClick={() => setEditing("rename")}>
                Renomear marketplace
              </button>
              <button type="button" className="menu__danger" onClick={onDelete}>
                Excluir marketplace
              </button>
            </Menu>
          )}
        </div>
      </div>
    </section>
  );
}
