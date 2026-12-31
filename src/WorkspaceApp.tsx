import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AnnualReportDialog } from "./components/AnnualReportDialog";
import { AppToasts } from "./components/AppToasts";
import { BackupNotices } from "./components/BackupNotices";
import { ClientSummaryDialog } from "./components/ClientSummaryDialog";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { FinancialPanel } from "./components/FinancialPanel";
import { HistoryTable } from "./components/HistoryTable";
import { RevenueAdsChart } from "./components/RevenueAdsChart";
import { revenueAdsTrend } from "./domain/trend";
import { ChannelMixChart } from "./components/ChannelMixChart";
import { MonthCompare } from "./components/MonthCompare";
import { channelMix, clientChannels } from "./domain/channelMix";
import { isWindowMode, storeRange } from "./domain/consolidated";
import { STORE_RANGES } from "./ui/storeComparison";
import { effectiveLimit } from "./domain/marketplace";
import { MoveLegacyNote, SplitLegacyNote } from "./components/LegacyNotes";
import { MarketNavigation } from "./components/MarketNavigation";
import { MonthForm } from "./components/MonthForm";
import { MonthlyReportButton } from "./components/MonthlyReportButton";
import { OverviewEntry } from "./components/OverviewEntry";
import { trendInsight } from "./ui/trendInsight";
import { BackupFooter } from "./components/BackupFooter";
import { CATALOG_CHANGED } from "./ui/clientCatalogBridge";
import { HomeScreen } from "./components/HomeScreen";
import { PageHeader } from "./components/PageHeader";
import { RecoveredDraftNote } from "./components/RecoveredDraftNote";
import { SplitMonth } from "./components/SplitMonth";
import { StorageAlert } from "./components/StorageAlert";
import { Menu } from "./components/Menu";
import { QuickEntry, type QuickSave } from "./components/QuickEntry";
import { StoreConsolidated } from "./components/StoreConsolidated";
import { YearSummary } from "./components/YearSummary";
import { cutoffForSave, cutoffQuestion } from "./domain/cutoff";
import {
  GENERAL,
  marketplaceName,
  savedRecord,
  scopedRecords,
  type MarketRecord,
  type AdsLimit,
  type Workspace,
} from "./domain/marketplace";
import { FIELD_ORDER, nextEmptyPeriod, validateDraft, type Draft } from "./domain/monthDraft";
import { formatDayMonth, periodKey, samePeriod, type Period } from "./domain/period";
import { getBrowserStorage, STORAGE_KEY } from "./storage/base";
import {
  distributeWorkspaceMonth,
  initializeWorkspace,
  loadWorkspace,
  recordSetSignature,
  saveMarketRecord,
  saveMarketRecords,
  saveWorkspaceWeek,
  setWorkspaceGoal,
  setWorkspaceLimit,
  undoLastChange,
  type WorkspaceLoad,
} from "./storage/workspace";
import { emptyWorkspace, WORKSPACE_VERSION, type WorkspaceResult } from "./storage/workspaceFormat";
import { checkEntry } from "./domain/entryCheck";
import { homePeriod } from "./domain/home";
import { useAreas } from "./ui/areas";
import { backupFileActions } from "./ui/backupFileActions";
import { buildBackupNote } from "./ui/backupNote";
import { clientActions } from "./ui/clientActions";
import { downloadText } from "./ui/download";
import { logEvent } from "./ui/eventLog";
import { inProgressHint } from "./ui/formHints";
import { readLastView, saveLastView } from "./ui/lastView";
import { reportUnsavedChanges } from "./ui/nativeWindow";
import { formToSave } from "./ui/saveShortcut";
import { buildPeriodGroups } from "./ui/periodOptions";
import {
  afterUndo,
  protectOperation,
  rawOf,
  UNDO,
  undoPoint,
  viewIsGone,
  type OpenView,
} from "./ui/protectedOperation";
import { count } from "./ui/texts";
import { useConfirm } from "./ui/useConfirm";
import { useLastExport } from "./ui/useLastExport";
import { useMonthDraft } from "./ui/useMonthDraft";
import { useStableHandlers } from "./ui/useStableHandlers";
import { useNativeBackup } from "./ui/useNativeBackup";
import { useToast, type ToastAction } from "./ui/useToast";
import { useToday } from "./ui/useToday";
import type { WorkspaceContext } from "./ui/workspaceContext";

const WeeklyScreen = lazy(() => import("./components/WeeklyScreen").then(module => ({ default: module.WeeklyScreen })));
const NO_SUM = { enabled: false, keys: [] as readonly string[] };

const focusLater = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
/** Aperta o botão que abre um cadastro, se ele ainda está fechado. */
const openLater = (id: string) =>
  requestAnimationFrame(() => {
    const opener = document.getElementById(id);
    opener?.scrollIntoView({ block: "center" });
    if (opener?.getAttribute("aria-expanded") === "false") opener.click();
  });

/** Leva a tela e o foco a um título, depois que o novo conteúdo foi desenhado. */
function goTo(id: string) {
  requestAnimationFrame(() => {
    const target = document.getElementById(id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  });
}

export function WorkspaceApp() {
  const storage = useMemo(getBrowserStorage, []);
  const today = useToday();
  const [initial] = useState(() => loadWorkspace(storage));
  const [load, setLoad] = useState<WorkspaceLoad>(initial);
  const [base, setBase] = useState<Workspace>(() =>
    initial.status === "ready" || initial.status === "absent" ? initial.base : emptyWorkspace(),
  );
  const [{ clientId, marketId }, setView] = useState(() => readLastView(storage, base));
  const [period, setPeriod] = useState<Period>(() => {
    const latest = base.records.find(r => r.clientId === clientId);
    return latest ? { year: latest.year, month: latest.month } : { year: today.year, month: today.month };
  });
  const form = useMonthDraft(savedRecord(base, clientId, marketId, period), period, today, marketId === GENERAL);
  const { toast, show, dismiss } = useToast();
  const { ask, dialog } = useConfirm();
  const [screen, setScreen] = useState<"month" | "weekly" | "quick">("month");
  /** Cada gravação recomeça o lançamento rápido a partir do que ficou salvo. */
  const [quickSaves, setQuickSaves] = useState(0);
  const [summary, setSummary] = useState<{ clientId: string; period: Period } | null>(null);
  const areas = useAreas();
  /** Mês escolhido no Início; `null` acompanha o mês atual. */
  const [homeMonth, setHomeMonth] = useState<Period | null>(null);
  const [yearOpenFor, setYearOpenFor] = useState<string | null>(null);
  const [annualReport, setAnnualReport] = useState<{ clientId: string; scope: string; year: number } | null>(null);
  const [distribution, setDistribution] = useState<{ clientId: string; period: Period; source: MarketRecord[] } | null>(
    null,
  );
  const [recoveredDraft, setRecoveredDraft] = useState<Draft | null>(null);
  const [limitDirty, setLimitDirty] = useState(false);
  const [screenDirty, setScreenDirty] = useState(false);
  const [budgetEpoch, setBudgetEpoch] = useState(0);
  const [monthSum, setMonthSum] = useState(NO_SUM);
  const [fromHistory, setFromHistory] = useState(false);
  const [migrationInfo, setMigrationInfo] = useState(initial.status === "ready" && initial.sourceVersion < 3);
  const { lastExport, markExported } = useLastExport(storage);
  const pairsRef = useRef<HTMLInputElement>(null),
    revenueRef = useRef<HTMLInputElement>(null),
    adsRef = useRef<HTMLInputElement>(null);
  const fields = { pairs: pairsRef, revenue: revenueRef, ads: adsRef };
  /** Uma operação protegida por vez: a cópia em arquivo é gravada antes de mudar a base. */
  const protecting = useRef(false);
  const backup = useNativeBackup({ storage, base, load, busy: protecting, show });

  const records = useMemo(
    () => (clientId ? scopedRecords(base, clientId, marketId) : []),
    [base.records, clientId, marketId],
  );
  const record = useMemo(() => records.find(r => samePeriod(r, period)) ?? null, [records, period]);
  const groups = useMemo(() => buildPeriodGroups(records, period, today), [records, period, today.year, today.month]);
  const markets = base.marketplaces.filter(m => m.clientId === clientId).map(m => ({ ...m, name: marketplaceName(m) }));
  const channels = markets.filter(m => m.kind === "marketplace");
  const legacyId = markets.find(m => m.kind === "legacy")?.id;
  const legacyMonths = base.records.filter(r => r.marketplaceId === legacyId).length;
  const client = base.clients.find(c => c.id === clientId);
  const scopeName =
    marketId === GENERAL
      ? "Todos os marketplaces"
      : (markets.find(m => m.id === marketId)?.name ?? "Marketplace removido");
  const canWrite = load.status === "ready" || load.status === "absent";
  // Sem cliente ou com a base ilegível, a tela mensal tem o que fazer primeiro: a aba passa para ela.
  const homeReady = canWrite && base.clients.length > 0;
  useEffect(() => {
    if ((areas.home || areas.consolidated) && !homeReady) areas.openSales();
  }, [areas, homeReady]);
  const dirty = form.dirty || limitDirty || distribution !== null || recoveredDraft !== null || screenDirty;
  const backupNote = buildBackupNote(backup.state, base.records.length > 0, lastExport, new Date());
  const { reportBackup } = areas;
  // A barra do topo mostra a situação do backup em todas as áreas.
  useEffect(() => {
    reportBackup?.(backupNote);
  }, [reportBackup, backupNote?.text, backupNote?.title, backupNote?.problem]);

  const baseRef = useRef(base);
  baseRef.current = base;
  const view: OpenView = { clientId, marketId, period, formDirty: form.dirty, dirty, draft: form.draft };
  const currentRef = useRef(view);
  currentRef.current = view;
  const [snapshotFailed, reportSnapshotFailure] = useState(false);
  const protection = { storage, reportSnapshotFailure, lock: protecting, view: () => currentRef.current };

  const openForm = form.open;
  const selectNow = useCallback(
    (next: Workspace, client: string | null, market: string, month: Period) => {
      if (client !== currentRef.current.clientId) setMonthSum(NO_SUM);
      setView({ clientId: client, marketId: market });
      setPeriod(month);
      openForm(savedRecord(next, client, market, month));
      setBudgetEpoch(epoch => epoch + 1);
      setLimitDirty(false);
      setDistribution(null);
      setFromHistory(false);
    },
    [openForm],
  );

  /** Formulário sem rascunho acompanha o que está salvo; com rascunho, nada é trocado. */
  const followSaved = useCallback(
    (next: Workspace) => {
      const now = currentRef.current;
      if (!now.formDirty) openForm(savedRecord(next, now.clientId, now.marketId, now.period));
    },
    [openForm],
  );

  const accept = useCallback(
    (result: WorkspaceResult, message: string, action?: ToastAction): Workspace | null => {
      if (!result.ok) {
        show(result.reason, "error");
        return null;
      }
      setBase(result.base);
      setLoad({
        status: "ready",
        base: result.base,
        sourceVersion: result.base.schemaVersion,
        raw: JSON.stringify(result.base),
      });
      followSaved(result.base);
      if (message) show(message, "success", action);
      return result.base;
    },
    [show, followSaved],
  );

  useEffect(() => {
    const refresh = (event: Event) => {
      const result = (event as CustomEvent<WorkspaceResult>).detail;
      if (result?.ok) accept(result, "");
    };
    window.addEventListener(CATALOG_CHANGED, refresh);
    return () => window.removeEventListener(CATALOG_CHANGED, refresh);
  }, [accept]);

  /** "Desfazer" do aviso: volta à base lida antes da operação (`before`), se nada mudou depois dela. */
  function acceptUndoable(result: WorkspaceResult, message: string, before: string | null): Workspace | null {
    const { clientId: client, marketId: market, period: month } = currentRef.current;
    const point = undoPoint(result, before);
    if (!point) return accept(result, message);
    const restore = () => {
      const view = currentRef.current;
      const restored = accept(
        undoLastChange(storage, point.before, point.after),
        "Desfeito. Os dados voltaram como estavam.",
      );
      if (!restored) return;
      void logEvent("desfeito");
      const { reselect, rescue } = afterUndo(restored, view);
      if (rescue) setRecoveredDraft(rescue);
      if (reselect) selectNow(restored, client, market, month);
    };
    // A base que o Desfazer troca também é guardada em arquivo: pode ser a única com dados bons.
    const action: ToastAction = {
      label: "Desfazer",
      run: async () => {
        const problem = await protectOperation({ ...protection, reason: UNDO, expectedRaw: point.after }, restore);
        // O clique já fechou o aviso: se ainda dá para desfazer, o botão volta junto com o erro.
        if (problem) show(problem, "error", rawOf(loadWorkspace(storage)) === point.after ? action : undefined);
      },
    };
    return accept(result, message, action);
  }

  useEffect(() => {
    // Bases atuais já foram validadas na leitura. Só a primeira abertura e a migração gravam aqui.
    if (initial.status !== "absent" && !(initial.status === "ready" && initial.sourceVersion < WORKSPACE_VERSION))
      return;
    const result = initializeWorkspace(storage);
    if (result.ok) accept(result, "");
    else show(result.reason, "error");
  }, [initial, storage, accept, show]);

  useEffect(() => {
    const counts: Record<string, number> =
      initial.status === "ready"
        ? {
            clientes: initial.base.clients.length,
            lancamentos: initial.base.records.length,
            formato: initial.sourceVersion,
          }
        : {};
    void logEvent(
      initial.status === "invalid"
        ? "base-ilegivel"
        : initial.status === "unavailable"
          ? "base-indisponivel"
          : "base-carregada",
      counts,
    );
  }, [initial]);

  useEffect(() => {
    if (clientId) saveLastView(storage, { clientId, marketId });
  }, [storage, clientId, marketId]);
  useEffect(() => {
    void reportUnsavedChanges(dirty);
  }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      const latest = loadWorkspace(storage),
        now = currentRef.current;
      setLoad(latest);
      if (latest.status !== "ready" && latest.status !== "absent") {
        show(
          "Os dados foram alterados ou removidos em outra janela. Seu rascunho foi mantido; reabra o controle para conferir.",
          "error",
        );
        return;
      }
      const next = latest.base;
      setBase(next);
      const removed = viewIsGone(next, now);
      if (latest.status === "ready" && !removed) {
        followSaved(next);
        return;
      }
      if (now.formDirty) setRecoveredDraft(now.draft);
      selectNow(next, next.clients[0]?.id ?? null, GENERAL, now.period);
      if (latest.status === "absent")
        show("A base foi apagada em outra janela. Um rascunho pendente pode ser baixado no aviso.", "error");
      else
        show(
          "Cliente ou marketplace removido em outra janela. A lista foi atualizada; um rascunho pendente pode ser baixado no aviso.",
        );
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [storage, show, selectNow, followSaved]);

  function afterDiscard(action: () => void, focusAfter?: string) {
    if (!dirty) {
      action();
      return;
    }
    ask({
      title: "Descartar alterações não salvas?",
      description:
        "Há valores ainda não salvos no formulário, no teto de Ads ou na distribuição. Confirme para mudar a seleção.",
      label: "Descartar alterações",
      cancelLabel: "Continuar editando",
      ...(focusAfter === undefined ? {} : { focusAfter }),
      action: () => {
        setRecoveredDraft(null);
        action();
      },
    });
  }

  function select(client: string | null, market: string, month: Period) {
    if (client === clientId && market === marketId && samePeriod(month, period)) return;
    afterDiscard(() => selectNow(baseRef.current, client, market, month));
  }

  /** Abre o cliente no mês, a partir do Início ou da lista de pendências. */
  function openClientMonth(client: string, market: string, month: Period) {
    const arrive = () => {
      areas.openSales();
      requestAnimationFrame(() => {
        if (market === GENERAL) {
          document.querySelector<HTMLElement>("main.workspace")?.focus({ preventScroll: true });
          window.scrollTo(0, 0);
        } else pairsRef.current?.focus();
      });
    };
    if (screen === "month" && client === clientId && market === marketId && samePeriod(month, period)) arrive();
    else
      afterDiscard(
        () => {
          setScreen("month");
          setScreenDirty(false);
          selectNow(baseRef.current, client, market, month);
          arrive();
        },
        market === GENERAL ? undefined : "campo-pares",
      );
  }

  /** Lançamento rápido: todos os marketplaces do cliente no mês. */
  function openQuickEntry(client: string, month: Period) {
    if (screen === "quick" && client === clientId && samePeriod(month, period)) {
      areas.openSales();
      return;
    }
    afterDiscard(() => {
      selectNow(baseRef.current, client, GENERAL, month);
      setQuickSaves(0);
      setScreen("quick");
      areas.openSales();
    }, "rapido-0-pairs");
  }

  function saveQuickEntry(rows: readonly QuickSave[], warnings: readonly string[]) {
    const save = () => {
      const next = accept(
        saveMarketRecords(storage, rows),
        `${count(rows.length, "lançamento salvo", "lançamentos salvos")}. A visão geral foi recalculada.`,
      );
      void logEvent(next ? "mes-salvo" : "mes-falha");
      if (next) setQuickSaves(saves => saves + 1);
    };
    if (warnings.length === 0) save();
    else askToCheck(warnings, save);
  }

  /** O que parece erro de digitação vira pergunta; nunca impede de salvar. */
  function askToCheck(warnings: readonly string[], save: () => void) {
    ask({
      title: "Confira antes de salvar",
      description: warnings.join("\n"),
      label: "Está certo, salvar",
      cancelLabel: "Voltar e corrigir",
      caution: true,
      action: save,
    });
  }

  function openFromHistory(month: Period) {
    const arrive = () => {
      setFromHistory(true);
      goTo("painel-titulo");
    };
    if (samePeriod(month, period)) arrive();
    else
      afterDiscard(() => {
        selectNow(baseRef.current, clientId, marketId, month);
        arrive();
      });
  }
  const backToHistory = useCallback(() => {
    setFromHistory(false);
    goTo("historico-titulo");
  }, []);

  /** Abre outra tela já sem rascunhos: ela mostra só o que está salvo. */
  function openScreen(next: "weekly") {
    afterDiscard(() => {
      selectNow(baseRef.current, clientId, marketId, period);
      setScreen(next);
    });
  }
  function closeScreen(openerId: string) {
    setScreen("month");
    setScreenDirty(false);
    focusLater(openerId);
  }

  /** Entrega à operação a base conferida logo antes dela, para o Desfazer. */
  async function protect(reason: string, action: (before: string | null) => void, expectedRaw = rawOf(load)) {
    const problem = await protectOperation({ ...protection, reason, expectedRaw }, () => action(expectedRaw));
    if (problem) show(problem, "error");
  }

  const context: WorkspaceContext = {
    storage,
    base,
    load,
    today,
    view: () => currentRef.current,
    ask,
    show,
    accept,
    acceptUndoable,
    protect,
    afterDiscard,
    selectNow,
  };
  const { confirmRestore, importBackup, exportBackup, resetUnreadable } = backupFileActions(context, {
    onExported: markExported,
    onRestored: () => {
      setRecoveredDraft(null);
      backup.recheckAfterRestore();
    },
  });
  const { addClient, addMarket, rename, deleteEntity, deleteMonth, deleteDay, moveLegacy } = clientActions(
    context,
    { clientId, clientName: client?.name, marketId, marketName: scopeName, period, markets, legacyMonths },
    {
      onMarketAdded: () => requestAnimationFrame(() => pairsRef.current?.focus()),
      onMonthDeleted: month => setMonthSum(sum => ({ ...sum, keys: sum.keys.filter(key => key !== periodKey(month)) })),
    },
  );

  const saveLimit = useCallback(
    (limit: AdsLimit | null) =>
      clientId !== null &&
      accept(
        setWorkspaceLimit(storage, clientId, period, marketId, limit),
        limit === null ? "Teto removido." : "Teto de Ads atualizado.",
      ) !== null,
    [storage, clientId, period, marketId, accept],
  );

  function saveMonth(chosenDay = form.cutoff, checked = false) {
    if (!clientId || marketId === GENERAL) return;
    const { source, draft } = form;
    const parsed = validateDraft(draft, period);
    if (!parsed.ok) {
      flushSync(() => form.setErrors(parsed.errors));
      const first = FIELD_ORDER.find(field => parsed.errors[field]);
      if (first) fields[first].current?.focus();
      return;
    }
    const question = cutoffQuestion(period, today, chosenDay, source, parsed.record);
    if (question) {
      const old = formatDayMonth({ day: question.saved, month: period.month });
      const latest = formatDayMonth({ day: question.latest, month: period.month });
      ask({
        title: "Estes totais vão até que dia?",
        description: question.fullMonth
          ? `Os valores mudaram, mas este mês está salvo só até ${old}.`
          : `Os valores mudaram, mas a data salva é ${old}. A média e a projeção dividem os totais pelos dias até essa data.`,
        label: question.fullMonth ? "Mês inteiro" : `Até ${latest} (ontem)`,
        cancelLabel: "Voltar ao formulário",
        alternative: {
          label: question.fullMonth ? `Só até ${old}` : `Continua ${old}`,
          action: () => saveMonth(question.saved),
        },
        action: () => saveMonth(question.latest),
      });
      return;
    }
    const throughDay = cutoffForSave(period, today, chosenDay, source);
    const saved: MarketRecord = {
      ...parsed.record,
      clientId,
      marketplaceId: marketId,
      ...(throughDay === undefined ? {} : { throughDay }),
    };
    const history = base.records.filter(r => r.clientId === clientId && r.marketplaceId === marketId);
    const warnings = checked ? [] : checkEntry(saved, source, history, today);
    if (warnings.length > 0) {
      askToCheck(warnings, () => saveMonth(chosenDay, true));
      return;
    }
    const next = accept(
      saveMarketRecord(storage, saved, source),
      source ? "Mês atualizado. A visão geral foi recalculada." : "Mês salvo. A visão geral foi recalculada.",
    );
    void logEvent(next ? (source ? "mes-atualizado" : "mes-salvo") : "mes-falha");
    if (next) openForm(saved);
  }

  function openDistribution() {
    if (!clientId) return;
    afterDiscard(() => {
      selectNow(baseRef.current, clientId, marketId, period);
      setDistribution({
        clientId,
        period,
        source: baseRef.current.records.filter(r => r.clientId === clientId && samePeriod(r, period)),
      });
    });
  }

  function saveDistribution(parts: readonly MarketRecord[]): boolean {
    if (!distribution) return false;
    const plan = distribution;
    const distribute = () =>
      void protect("distribuir-mes", before => {
        const result = distributeWorkspaceMonth(
          storage,
          plan.clientId,
          plan.period,
          parts,
          recordSetSignature(plan.source),
        );
        const next = acceptUndoable(result, "Mês distribuído. Os três totais originais foram preservados.", before);
        if (next) selectNow(next, plan.clientId, GENERAL, plan.period);
      });
    if (limitDirty) {
      ask({
        title: "Concluir a distribuição?",
        description: "O teto de Ads digitado e não aplicado será descartado.",
        label: "Concluir",
        action: distribute,
      });
    } else distribute();
    return true;
  }

  /** Leva ao lançamento do mês aberto: o formulário do marketplace ou, na Visão geral, o rápido. */
  function fillMonth() {
    if (!clientId) return;
    if (marketId !== GENERAL) fields.pairs.current?.focus();
    else if (channels.length > 0) openQuickEntry(clientId, period);
    else openLater("cadastrar-marketplace");
  }
  function addMarketTo(id: string) {
    openClientMonth(id, GENERAL, period);
    openLater("cadastrar-marketplace");
  }

  /** Ctrl+S: envia o formulário visível, com as mesmas conferências do botão dele. */
  function saveVisible() {
    if (document.querySelector("dialog[open]")) return;
    const choice = formToSave(document.activeElement?.closest("form") ?? null, [...document.querySelectorAll("form")]);
    if (choice.kind === "save") choice.form.requestSubmit();
    else if (choice.kind === "elsewhere")
      show("A edição não salva está em Vendas e Ads.", "info", { label: "Abrir", run: () => areas.openSales() });
    else show("Tudo salvo. Não há alterações nesta tela.");
  }

  /** Cliente que ficou aberto no Precificador. Um rascunho daqui nunca é trocado sem perguntar. */
  function followClient(id: string) {
    const next = base.clients.find(item => item.id === id);
    if (!next || id === clientId) return;
    if (dirty) show(`Vendas e Ads continua em ${client?.name ?? "outro cliente"}: há uma edição não salva.`);
    else selectNow(baseRef.current, id, GENERAL, period);
  }

  // Sair com edição não salva não perde nada: a tela só fica escondida. O aviso diz onde ela está.
  const lastArea = useRef(areas.current);
  useEffect(() => {
    const left = lastArea.current === "vendas" && areas.current !== "vendas";
    lastArea.current = areas.current;
    if (left && dirty)
      show("Há uma edição não salva em Vendas e Ads. Ela continua lá até você salvar ou fechar o programa.", "info", {
        label: "Voltar e salvar",
        run: () => areas.openSales(),
      });
  }, [areas.current]);

  const panelActions = useStableHandlers({
    fill: fillMonth,
    general: () => {
      if (clientId) select(clientId, GENERAL, period);
    },
  });
  const historyActions = useStableHandlers({ open: openFromHistory, remove: deleteMonth });
  const topBarActions = useStableHandlers({
    exportBackup,
    importBackup: (file: File) => void importBackup(file),
    openClient: (id: string) => openClientMonth(id, GENERAL, period),
    openQuickEntry: (id: string) => openQuickEntry(id, period),
    openWeekly: () => {
      areas.openSales();
      openScreen("weekly");
    },
    followClient,
    save: saveVisible,
  });
  const { register } = areas;
  useEffect(() => {
    register?.({
      ...topBarActions,
      clients: base.clients,
      activeClientId: clientId,
      canExport: load.status === "ready",
      canImport: load.status !== "unavailable",
    });
  }, [register, topBarActions, base.clients, clientId, load.status]);

  const notices = (
    <BackupNotices
      state={backup.state}
      base={load.status === "ready" ? base : null}
      canRestore={load.status !== "unavailable"}
      onRestore={confirmRestore}
      onKeep={review => void backup.keepCurrent(review)}
      onRetry={backup.retry}
    />
  );

  const recoveredDraftNote = recoveredDraft && (
    <RecoveredDraftNote draft={recoveredDraft} onDismiss={() => setRecoveredDraft(null)} />
  );

  const monthScreen = () => (
    <div className="page">
      <PageHeader
        clients={base.clients}
        activeClientId={clientId}
        onClientChange={id => select(id, GENERAL, period)}
        onAllStores={() => areas.openConsolidated?.()}
        onAddClient={addClient}
        onRenameClient={(name, done) => rename("client", name, done)}
        onDeleteClient={() => deleteEntity("client")}
        disabled={!canWrite}
      />
      {notices}
      <StorageAlert
        load={load}
        allowReset={!(load.status === "invalid" && load.newer)}
        onDownload={() => {
          if (load.status === "invalid") downloadText("controle-vendas-ads-dados-originais.json", load.raw);
        }}
        onReset={resetUnreadable}
      />
      {migrationInfo && (
        <div className="migration-note">
          <p>
            Seus lançamentos anteriores estão preservados em <strong>Lançamentos anteriores</strong>. A Visão geral
            mantém a soma original. Para dividi-los entre canais, use <strong>Detalhar mês</strong>.
          </p>
          <button type="button" className="btn-secondary btn-compact" onClick={() => setMigrationInfo(false)}>
            Entendi
          </button>
        </div>
      )}
      {recoveredDraftNote}
      <main className="workspace" tabIndex={-1} aria-label={client ? `Controle de ${client.name}` : "Controle mensal"}>
        {canWrite &&
          (client ? (
            clientScreen(client.id, client.name)
          ) : (
            <section className="panel empty-clients">
              <h2 className="panel-title">Comece pelo seu primeiro cliente</h2>
              <p>Cada cliente terá seus marketplaces, lançamentos e tetos de Ads.</p>
              <div className="action-note">
                <button type="button" className="btn-primary" onClick={() => openLater("cadastrar-cliente")}>
                  Cadastrar cliente
                </button>
              </div>
            </section>
          ))}
      </main>
      {client && yearOpenFor === client.id && (
        <YearSummary
          base={base}
          clientId={client.id}
          clientName={client.name}
          initialScope={marketId}
          initialPeriod={period}
          today={today}
          onReport={(year, scope) => setAnnualReport({ clientId: client.id, scope, year })}
          onClose={() => setYearOpenFor(null)}
        />
      )}
      {client && annualReport?.clientId === client.id && (
        <AnnualReportDialog
          base={base}
          clientId={client.id}
          clientName={client.name}
          initialScope={annualReport.scope}
          initialYear={annualReport.year}
          today={today}
          dirty={form.dirty}
          onClose={() => setAnnualReport(null)}
        />
      )}
    </div>
  );

  const clientScreen = (id: string, name: string) => (
    <>
      <MarketNavigation
        key={id}
        markets={markets}
        activeId={marketId}
        onSelect={market => select(id, market, period)}
        onAdd={addMarket}
        onRename={(newName, done) => rename("marketplace", newName, done)}
        onDelete={() => deleteEntity("marketplace")}
        actions={
          <>
            <MonthlyReportButton
              base={base}
              clientId={id}
              scope={marketId}
              period={period}
              today={today}
              saved={record !== null}
              dirty={form.dirty}
              onNotice={show}
              onEnterMissing={market => select(id, market, period)}
            />
            <button
              type="button"
              className="btn-secondary btn-compact"
              disabled={!base.records.some(r => r.clientId === id && samePeriod(r, period))}
              onClick={() => setSummary({ clientId: id, period })}
            >
              Resumo para WhatsApp
            </button>
            <Menu id="abrir-relatorios" label="Mais relatórios">
              <button type="button" onClick={() => setYearOpenFor(id)}>
                Resumo do ano
              </button>
              <button
                type="button"
                onClick={() => setAnnualReport({ clientId: id, scope: marketId, year: period.year })}
              >
                Relatório anual
              </button>
              <button type="button" onClick={() => areas.openConsolidated?.()}>
                Consolidado de lojas
              </button>
              <button type="button" onClick={() => openScreen("weekly")}>
                Controle semanal
              </button>
            </Menu>
          </>
        }
      />
      {legacyMonths > 0 && marketId === GENERAL && !distribution && (
        <MoveLegacyNote months={legacyMonths} channels={channels} onMove={moveLegacy} />
      )}
      {legacyId && savedRecord(base, id, legacyId, period) && !distribution && (
        <SplitLegacyNote onSplit={openDistribution} />
      )}
      {distribution && (
        <SplitMonth
          key={recordSetSignature(distribution.source)}
          markets={markets}
          source={distribution.source}
          clientId={distribution.clientId}
          period={distribution.period}
          onSave={saveDistribution}
          onCancel={() =>
            ask({
              title: "Cancelar distribuição?",
              description:
                "Os totais originais continuam salvos. Os valores digitados nesta distribuição serão descartados.",
              label: "Cancelar distribuição",
              cancelLabel: "Continuar editando",
              action: () => setDistribution(null),
            })
          }
        />
      )}
      <div className="top-grid">
        {marketId === GENERAL ? (
          <OverviewEntry
            base={base}
            clientId={id}
            markets={markets}
            period={period}
            periodGroups={groups}
            onPeriodChange={month => select(id, marketId, month)}
            onOpen={market => select(id, market, period)}
            onQuickEntry={() => openQuickEntry(id, period)}
          />
        ) : (
          <MonthForm
            selected={period}
            periodGroups={groups}
            draft={form.draft}
            errors={form.errors}
            isExisting={record !== null}
            hint={inProgressHint(period, today)}
            dirty={form.dirty}
            inputRefs={fields}
            onPeriodChange={month => select(id, marketId, month)}
            onEdit={form.edit}
            onBlur={form.leave}
            onSubmit={() => saveMonth()}
            onNewMonth={() => {
              const next = nextEmptyPeriod(records, period);
              if (next) select(id, marketId, next);
            }}
            cutoff={
              form.choices && {
                value: form.cutoff ?? form.defaultCutoff ?? form.choices.max,
                max: form.choices.max,
                fullMonth: form.choices.fullMonth,
                month: period.month,
                saved: !form.source
                  ? null
                  : form.source.throughDay
                    ? `Salvo com totais até ${formatDayMonth({ day: form.source.throughDay, month: period.month })}.`
                    : "Salvo sem data de corte.",
              }
            }
            onCutoffChange={form.setCutoff}
            onFullMonth={form.choices?.fullMonth ? () => saveMonth(form.choices!.max) : undefined}
          />
        )}
        <FinancialPanel
          budgetEpoch={budgetEpoch}
          base={base}
          clientId={id}
          marketId={marketId}
          period={period}
          today={today}
          onLimit={saveLimit}
          onLimitDirty={setLimitDirty}
          onBackToHistory={fromHistory ? backToHistory : undefined}
          onFill={panelActions.fill}
          onOpenGeneral={panelActions.general}
        />
      </div>
      <RevenueAdsChart
        key={`grafico/${id}/${marketId}`}
        months={revenueAdsTrend(records, period, today)}
        limit={effectiveLimit(base, id, period, marketId)}
        scopeName={`${name} · ${scopeName}`}
        insight={trendInsight({
          months: revenueAdsTrend(records, period, today),
          records,
          today,
          limit: effectiveLimit(base, id, period, marketId),
        })}
      />
      <div className="window-links" role="group" aria-label={`Ver ${name} no Consolidado`}>
        <span>Ver {name} no Consolidado:</span>
        {STORE_RANGES.filter(item => isWindowMode(item.id)).map(item => (
          <button
            key={item.id}
            type="button"
            className="btn-ghost"
            onClick={() => areas.openConsolidated?.({ mode: item.id, clientId: id })}
          >
            {item.label}
          </button>
        ))}
      </div>
      <MonthCompare
        key={`comparar/${id}/${marketId}`}
        records={records}
        period={period}
        today={today}
        scopeName={`${name} · ${scopeName}`}
      />
      {marketId === GENERAL && (
        <ChannelMixChart
          rows={channelMix(base, clientChannels(base, id), storeRange("month", period, today), today)}
          comparison="vs mês anterior"
          scopeName={name}
        />
      )}
      <HistoryTable
        key={`${id}/${marketId}`}
        records={records}
        today={today}
        selected={period}
        clientName={`${name} · ${scopeName}`}
        onOpen={historyActions.open}
        onDelete={historyActions.remove}
        sum={monthSum}
        onSumChange={setMonthSum}
        onFill={fillMonth}
      />
    </>
  );

  const showHome = areas.home && homeReady;
  const salesScreens = (
    <>
      {screen !== "month" && <div className="screen-notices">{notices}</div>}
      {screen === "month" && monthScreen()}
      {screen === "quick" && clientId && (
        <QuickEntry
          key={`${clientId}/${periodKey(period)}/${quickSaves}`}
          base={base}
          clientId={clientId}
          period={period}
          today={today}
          justSaved={quickSaves > 0}
          onDirty={setScreenDirty}
          onNavigate={openQuickEntry}
          onSave={saveQuickEntry}
          onClose={() => afterDiscard(() => closeScreen("abrir-rapido"))}
          onAddMarket={addMarketTo}
          onOpenMonth={(client, month) => openClientMonth(client, GENERAL, month)}
        />
      )}
      {screen === "weekly" && (
        <Suspense
          fallback={
            <div className="page">
              <p role="status">Abrindo o controle semanal…</p>
            </div>
          }
        >
          <WeeklyScreen
            base={base}
            initialClientId={clientId ?? ""}
            today={today}
            onDirty={setScreenDirty}
            onClose={() => closeScreen("abrir-relatorios")}
            onSave={(client, market, start, rows, signature) => {
              const result = saveWorkspaceWeek(storage, client, market, start, rows, signature);
              if (result.ok) accept(result, "");
              return result;
            }}
            onDelete={deleteDay}
            onAddMarket={addMarketTo}
          />
        </Suspense>
      )}
    </>
  );

  return (
    <>
      <div hidden={areas.current === "precificador"}>
        {showHome && (
          <>
            <div className="screen-notices">
              {notices}
              {recoveredDraftNote}
            </div>
            <HomeScreen
              base={base}
              period={homeMonth ?? homePeriod(base.records, today)}
              today={today}
              onPeriodChange={setHomeMonth}
              onNotice={show}
              onOpen={openClientMonth}
              onQuickEntry={openQuickEntry}
              onSummary={(client, month) => setSummary({ clientId: client, period: month })}
              onGoal={(client, month, cents) =>
                accept(
                  setWorkspaceGoal(storage, client, month, cents),
                  cents === null ? "Meta removida." : "Meta salva.",
                ) !== null
              }
            />
            <BackupFooter
              snapshotFailed={snapshotFailed}
              state={backup.state}
              pricing={areas.pricingBackup}
              retry={backup.retry}
            />
          </>
        )}
        {/* Escondida, e não desmontada: os rascunhos continuam lá. */}
        <div hidden={showHome || areas.consolidated}>{salesScreens}</div>
        {summary && base.clients.some(item => item.id === summary.clientId) && (
          <ClientSummaryDialog
            base={base}
            {...summary}
            today={today}
            dirty={form.dirty}
            onClose={() => setSummary(null)}
            onPrices={() => {
              setSummary(null);
              areas.openPricing?.(summary.clientId);
            }}
          />
        )}
        {areas.consolidated && homeReady && (
          <>
            <div className="screen-notices">{notices}</div>
            <StoreConsolidated
              base={base}
              initialPeriod={areas.fromHome ? (homeMonth ?? homePeriod(base.records, today)) : period}
              view={areas.consolidatedView ?? null}
              today={today}
              onClose={() => {
                areas.openSales();
                focusLater("area-consolidado");
              }}
              onClient={(id, month) => openClientMonth(id, GENERAL, month)}
              onWeekly={() => {
                areas.openSales();
                openScreen("weekly");
              }}
              onRegister={() => {
                areas.openSales();
                openLater("cadastrar-marketplace");
              }}
            />
          </>
        )}
      </div>
      <AppToasts toast={toast} onDismiss={dismiss} />
      <ConfirmDialog {...dialog} />
    </>
  );
}
