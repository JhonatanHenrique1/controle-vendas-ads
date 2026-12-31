import { GENERAL, savedRecord, type Marketplace } from "../domain/marketplace";
import { formatPeriodSentence, samePeriod, type Period } from "../domain/period";
import {
  createMarketplace,
  createWorkspaceClient,
  moveLegacyRecords,
  removeWorkspaceDay,
  removeWorkspaceEntity,
  removeWorkspaceMonth,
  renameWorkspaceEntity,
} from "../storage/workspace";
import type { WorkspaceResult } from "../storage/workspaceFormat";
import { logEvent } from "./eventLog";
import { discardNote, moveLegacyDescription, safetyNote } from "./questionTexts";
import { count } from "./texts";
import type { WorkspaceContext } from "./workspaceContext";

type Selected = {
  clientId: string | null;
  clientName: string | undefined;
  marketId: string;
  marketName: string;
  period: Period;
  markets: readonly Marketplace[];
  legacyMonths: number;
};
type Callbacks = { onMarketAdded: () => void; onMonthDeleted: (month: Period) => void };

/** Cadastrar, renomear e excluir clientes, marketplaces, meses e dias do que está aberto. */
export function clientActions(
  context: WorkspaceContext,
  selected: Selected,
  { onMarketAdded, onMonthDeleted }: Callbacks,
) {
  const { storage, base, today, view, ask, accept, acceptUndoable, protect, afterDiscard, selectNow } = context;
  const { clientId, clientName, marketId, marketName, period, markets, legacyMonths } = selected;

  function addClient(name: string, done: () => void) {
    afterDiscard(() => {
      const next = accept(createWorkspaceClient(storage, name), "Cliente cadastrado.");
      if (!next) return;
      void logEvent("cliente-criado", { clientes: next.clients.length });
      selectNow(next, next.clients.at(-1)!.id, GENERAL, { year: today.year, month: today.month });
      done();
    });
  }

  function addMarket(name: string, done: () => void) {
    if (!clientId) return;
    afterDiscard(() => {
      const next = accept(createMarketplace(storage, clientId, name), "Marketplace cadastrado.");
      if (!next) return;
      selectNow(next, clientId, next.marketplaces.at(-1)!.id, period);
      done();
      onMarketAdded();
    });
  }

  function rename(kind: "client" | "marketplace", name: string, done: () => void) {
    const id = kind === "client" ? clientId : marketId;
    const message = kind === "client" ? "Nome do cliente atualizado." : "Nome do marketplace atualizado.";
    if (id && accept(renameWorkspaceEntity(storage, kind, id, name), message)) done();
  }

  function deleteEntity(kind: "client" | "marketplace") {
    const isClient = kind === "client",
      id = isClient ? clientId : marketId;
    if (!id) return;
    const belongs = (row: { clientId: string; marketplaceId: string }) =>
      (isClient ? row.clientId : row.marketplaceId) === id;
    const monthly = base.records.filter(belongs).length,
      daily = base.dailyRecords.filter(belongs).length;
    ask({
      title: `Excluir ${isClient ? clientName : marketName}?`,
      description: `Serão removidos ${count(monthly, "lançamento mensal", "lançamentos mensais")}, ${count(daily, "diário", "diários")} e os tetos de Ads correspondentes. ${isClient ? "As planilhas de preços existentes serão preservadas no Precificador. " : ""}${safetyNote()}${discardNote(view().dirty)}`,
      label: isClient ? "Excluir cliente" : "Excluir marketplace",
      danger: true,
      focusAfter: isClient ? "cliente-ativo" : "filtro-visao-geral",
      action: () =>
        void protect(isClient ? "excluir-cliente" : "excluir-marketplace", before => {
          const next = acceptUndoable(
            removeWorkspaceEntity(storage, kind, id),
            isClient ? "Cliente excluído." : "Marketplace excluído.",
            before,
          );
          if (!next) return;
          if (isClient) void logEvent("cliente-excluido", { lancamentos: monthly });
          selectNow(next, isClient ? (next.clients[0]?.id ?? null) : clientId, GENERAL, period);
        }),
    });
  }

  function deleteMonth(month: Period) {
    if (!clientId) return;
    const names = markets
      .filter(m => (marketId === GENERAL || m.id === marketId) && savedRecord(base, clientId, m.id, month))
      .map(m => m.name);
    const affected =
      names.length === 1
        ? `Será excluído o lançamento de ${names[0]}.`
        : `Serão excluídos os lançamentos de ${names.length} marketplaces: ${names.join(", ")}.`;
    const opened = samePeriod(month, period);
    ask({
      title: `Excluir ${formatPeriodSentence(month)}?`,
      description: `${affected} ${safetyNote()}${discardNote(opened && view().dirty)}`,
      label: "Excluir mês",
      danger: true,
      focusAfter: "historico-titulo",
      action: () =>
        void protect("excluir-mes", before => {
          const next = acceptUndoable(
            removeWorkspaceMonth(storage, clientId, marketId, month),
            "Mês excluído.",
            before,
          );
          if (!next) return;
          void logEvent("mes-excluido");
          onMonthDeleted(month);
          if (opened) selectNow(next, clientId, marketId, period);
        }),
    });
  }

  async function deleteDay(row: Parameters<typeof removeWorkspaceDay>[1]): Promise<WorkspaceResult> {
    let result: WorkspaceResult = {
      ok: false,
      reason: "Não foi possível preservar a cópia anterior. Confira o backup e tente novamente.",
    };
    await protect("excluir-dia", before => {
      result = removeWorkspaceDay(storage, row);
      if (result.ok) acceptUndoable(result, "Dia excluído. O fechamento mensal foi preservado.", before);
    });
    return result;
  }

  function moveLegacy(target: Marketplace) {
    if (!clientId) return;
    ask({
      title: `Mover para ${target.name}?`,
      description: moveLegacyDescription(legacyMonths, target.name, view().dirty),
      label: "Mover",
      action: () =>
        void protect("mover-nao-separado", before => {
          const next = acceptUndoable(
            moveLegacyRecords(storage, clientId, target.id),
            `Meses movidos para ${target.name}.`,
            before,
          );
          if (next) selectNow(next, clientId, GENERAL, period);
        }),
    });
  }

  return { addClient, addMarket, rename, deleteEntity, deleteMonth, deleteDay, moveLegacy };
}
