import { useState } from "react";
import type { Marketplace } from "../domain/marketplace";
import { count } from "../ui/texts";

/** Meses antigos sem marketplace: passam todos para um canal, sem mudar nenhum total. */
export function MoveLegacyNote({
  months,
  channels,
  onMove,
}: {
  months: number;
  channels: readonly Marketplace[];
  onMove: (target: Marketplace) => void;
}) {
  const [choice, setChoice] = useState("");
  const target = channels.find(market => market.id === choice) ?? channels[0];
  if (!target) return null;
  return (
    <form
      className="legacy-note"
      onSubmit={event => {
        event.preventDefault();
        onMove(target);
      }}
    >
      <p>
        <strong>{count(months, "mês está", "meses estão")} nos lançamentos anteriores.</strong> Escolha o canal que
        recebe esses lançamentos; nenhum total muda.
      </p>
      <label className="sr-only" htmlFor="mover-para">
        Canal de destino
      </label>
      <select id="mover-para" className="control" value={target.id} onChange={event => setChoice(event.target.value)}>
        {channels.map(market => (
          <option key={market.id} value={market.id}>
            {market.name}
          </option>
        ))}
      </select>
      <button className="btn-secondary btn-compact" type="submit">
        Mover
      </button>
    </form>
  );
}

export function SplitLegacyNote({ onSplit }: { onSplit: () => void }) {
  return (
    <div className="legacy-note">
      <p>
        Este mês contém um total em <strong>Lançamentos anteriores</strong>. Para lançar esses valores por marketplace
        sem duplicá-los, distribua o mês primeiro. Você também pode continuar editando o total nos lançamentos
        anteriores.
      </p>
      <button type="button" className="btn-secondary btn-compact" onClick={onSplit}>
        Detalhar mês
      </button>
    </div>
  );
}
