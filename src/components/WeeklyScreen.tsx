import { useEffect, useMemo, useRef, useState } from "react";
import { GENERAL, marketplaceName, type Workspace } from "../domain/marketplace";
import { buildWeeklySummary, isIsoDay, isoDay, weekStart, type DailyRecord } from "../domain/weekly";
import { weeklyInsights } from "../domain/weeklyInsights";
import type { CalendarDay } from "../domain/period";
import type { WorkspaceResult } from "../storage/workspaceFormat";
import { downloadBlob } from "../ui/download";
import { reportFileName } from "../ui/fileName";
import { HelpNote } from "./HelpNote";
import { ActionNote } from "./ActionNote";
import { ConfirmDialog } from "./ConfirmDialog";
import { DailyWeekEditor } from "./DailyWeekEditor";
import { WeeklyCharts } from "./WeeklyCharts";
import { WeeklyMarketTable } from "./WeeklyMarketTable";
import { WeeklyToolbar } from "./WeeklyToolbar";
import { WeekSummaryPanel } from "./WeekSummaryPanel";

/** Na visão geral não há o que digitar: a pessoa escolhe antes o marketplace. */
type EntryPromptProps = {
  markets: Workspace["marketplaces"];
  onChoose: (marketId: string) => void;
  onAddMarket: () => void;
};

function EntryPrompt({ markets, onChoose, onAddMarket }: EntryPromptProps) {
  return (
    <section className="panel weekly-entry-prompt">
      <div>
        <div className="help-row">
          <h2 className="panel-title">Lançar as vendas diárias</h2>
          <HelpNote label="Como os diários funcionam">
            Os diários ficam separados do fechamento mensal e não o alteram; o backup inclui os dois. Dia sem preencher
            continua desconhecido: para um dia sem vendas, lance zero.
          </HelpNote>
        </div>
        <p>Escolha um marketplace para preencher pares, faturamento e Ads de cada dia.</p>
      </div>
      <div className="weekly-market-entry-actions">
        {markets.map(m => (
          <button type="button" className="btn-secondary" key={m.id} onClick={() => onChoose(m.id)}>
            {m.name}
          </button>
        ))}
      </div>
      {!markets.length && (
        <ActionNote actions={[{ label: "Cadastrar marketplace", run: onAddMarket }]}>
          Este cliente ainda não tem marketplaces.
        </ActionNote>
      )}
    </section>
  );
}

function WeekInsights({ insights }: { insights: string[] }) {
  return (
    <section className="panel weekly-insights" aria-labelledby="leitura-semana-titulo">
      <div className="help-row">
        <h2 id="leitura-semana-titulo" className="panel-title">
          Leitura da semana
        </h2>
        <HelpNote label="Limites da leitura da semana">
          As observações se limitam aos dados informados. Quedas não identificam causas nem comprovam lucro ou prejuízo.
        </HelpNote>
      </div>
      <ul>
        {insights.map(text => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </section>
  );
}

/** Cliente da semana. Se ele saiu da base e não há rascunho, vale o da tela mensal ou o primeiro. */
export function weeklyClient(clients: Workspace["clients"], chosen: string, monthly: string, dirty: boolean): string {
  const exists = (id: string) => clients.some(c => c.id === id);
  if (dirty || exists(chosen)) return chosen;
  return exists(monthly) ? monthly : (clients[0]?.id ?? chosen);
}

type Props = {
  base: Workspace;
  initialClientId: string;
  today: CalendarDay;
  onClose: () => void;
  onDirty: (dirty: boolean) => void;
  onSave: (
    clientId: string,
    marketId: string,
    start: string,
    rows: DailyRecord[],
    signature: string,
  ) => WorkspaceResult;
  onDelete: (row: DailyRecord) => Promise<WorkspaceResult>;
  /** Abre em Vendas e Ads o cadastro de marketplace do cliente. */
  onAddMarket?: (clientId: string) => void;
};
export function WeeklyScreen({
  base,
  initialClientId,
  today,
  onClose,
  onDirty,
  onSave,
  onDelete,
  onAddMarket = () => {},
}: Props) {
  const [chosenClient, setChosenClient] = useState(initialClientId);
  const [scope, setScope] = useState(GENERAL);
  const [day, setDay] = useState(() => weekStart(isoDay(today)));
  const start = weekStart(day);
  const [editorDirty, setEditorDirty] = useState(false);
  const clientId = weeklyClient(base.clients, chosenClient, initialClientId, editorDirty);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [pdfState, setPdfState] = useState<"idle" | "working" | "ready" | "error">("idle");
  const [pdfError, setPdfError] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  useEffect(() => {
    onDirty(editorDirty);
  }, [editorDirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const client = base.clients.find(c => c.id === clientId);
  const markets = useMemo(
    () => base.marketplaces.filter(m => m.clientId === clientId && m.kind === "marketplace"),
    [base.marketplaces, clientId],
  );
  const activeScope = editorDirty || scope === GENERAL || markets.some(m => m.id === scope) ? scope : GENERAL;
  const summary = useMemo(
    () => buildWeeklySummary(base, clientId, activeScope, start),
    [base, clientId, activeScope, start],
  );
  const source = useMemo(() => summary.rows.filter(r => r.marketplaceId === activeScope), [summary.rows, activeScope]);
  const insights = useMemo(() => weeklyInsights(summary), [summary]);
  const scopeName =
    activeScope === GENERAL ? "Todos os marketplaces" : marketplaceName(markets.find(m => m.id === activeScope));
  const change = (action: () => void) => {
    if (pdfState === "working") return;
    if (editorDirty) setPending(() => action);
    else {
      setPdfState("idle");
      action();
    }
  };
  function setWeek(date: string) {
    if (!isIsoDay(date)) return;
    if (weekStart(date) === start) setDay(date);
    else change(() => setDay(date));
  }
  function chooseScope(next: string) {
    if (next !== activeScope) change(() => setScope(next));
  }
  function chooseClient(next: string) {
    change(() => {
      setChosenClient(next);
      setScope(GENERAL);
    });
  }
  async function generatePdf() {
    if (editorDirty || !summary.total.count || pdfState === "working") return;
    setPdfState("working");
    try {
      const { createWeeklyPdf } = await import("../reports/weeklyPdf");
      const blob = createWeeklyPdf(base, clientId, scopeName, summary);
      const scopeLabel = activeScope === GENERAL ? null : scopeName;
      downloadBlob(
        reportFileName({ kind: "week", client: client?.name ?? "cliente", scope: scopeLabel, period: start }),
        blob,
      );
      setPdfState("ready");
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : "Não foi possível gerar o PDF. Tente novamente.");
      setPdfState("error");
    }
  }
  return (
    <div className="page weekly-page">
      <header className="weekly-page-head">
        <div>
          <h1 className="page-title" ref={title} tabIndex={-1}>
            Controle semanal
          </h1>
          <p className="form-hint">Vendas por dia e relatório para o cliente</p>
        </div>
        <div className="weekly-head-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => change(onClose)}
            disabled={pdfState === "working"}
          >
            Voltar ao mensal
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={editorDirty || !summary.total.count || pdfState === "working"}
            onClick={() => void generatePdf()}
          >
            {pdfState === "working" ? "Gerando PDF…" : "Gerar relatório PDF"}
          </button>
        </div>
      </header>
      <WeeklyToolbar
        clients={base.clients}
        markets={markets}
        clientId={clientId}
        scope={activeScope}
        day={day}
        today={isoDay(today)}
        onClient={chooseClient}
        onScope={chooseScope}
        onWeek={setWeek}
      />
      <div role="status" aria-atomic="true">
        {pdfState === "ready" && (
          <p className="weekly-saved">PDF gerado. Confira a pasta Downloads para abrir e imprimir.</p>
        )}
      </div>
      <div role="alert" aria-atomic="true">
        {pdfState === "error" && <p className="field-error">{pdfError}</p>}
      </div>
      {editorDirty && <p className="form-hint">Salve a semana para atualizar o resumo e liberar o relatório PDF.</p>}
      {!client ? (
        <section className="panel">
          <h2 className="panel-title">Este cliente não está mais na base</h2>
          <p>Seu rascunho permanece na tela. Copie os valores antes de trocar de cliente ou voltar ao mensal.</p>
        </section>
      ) : null}
      <main className="weekly-workspace" aria-label={`Controle semanal de ${client?.name ?? "cliente removido"}`}>
        <WeekSummaryPanel summary={summary} start={start} scopeName={scopeName} />
        {activeScope === GENERAL ? (
          <EntryPrompt
            markets={markets}
            onChoose={id => change(() => setScope(id))}
            onAddMarket={() => onAddMarket(clientId)}
          />
        ) : (
          <DailyWeekEditor
            key={`${clientId}/${activeScope}/${start}`}
            start={start}
            clientId={clientId}
            marketplaceId={activeScope}
            marketplaceName={scopeName}
            source={source}
            onDirty={setEditorDirty}
            onSave={(rows, signature) => onSave(clientId, activeScope, start, rows, signature)}
            onDelete={onDelete}
          />
        )}
        <WeeklyCharts summary={summary} />
        <WeekInsights insights={insights} />
        <WeeklyMarketTable byMarket={summary.byMarket} scope={activeScope} onScope={chooseScope} />
      </main>
      <ConfirmDialog
        open={pending !== null}
        title="Descartar alterações não salvas?"
        description="Os valores digitados nesta semana ainda não foram salvos. Você pode continuar editando ou descartá-los para mudar a seleção."
        cancelLabel="Continuar editando"
        confirmLabel="Descartar alterações"
        onCancel={() => setPending(null)}
        onConfirm={() => {
          const action = pending;
          setPending(null);
          setPdfState("idle");
          action?.();
        }}
      />
    </div>
  );
}
