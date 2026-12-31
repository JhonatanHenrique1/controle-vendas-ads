import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { calendarDayFromDate } from "../domain/period";
import { AREAS, isArea, type Area } from "../ui/areaRoles";
import { AreasContext, type Areas, type ConsolidatedView, type PricingBackup, type SalesActions } from "../ui/areas";
import { listen } from "@tauri-apps/api/event";
import { catalogBridge } from "../ui/clientCatalogBridge";
import { buildCommands, shortcutOf } from "../ui/commands";
import { BACKUP_FILE_INPUT, BackupMenu } from "./BackupMenu";
import { CommandPalette } from "./CommandPalette";
import { ConfirmDialog } from "./ConfirmDialog";
import { exitDescription, resolveExit } from "../ui/pricingExit";
import {
  createPricingHost,
  runDailyPricingBackup,
  type PricingHost,
  type PricingApi,
  type PricingPending,
} from "../ui/pricingHost";
import { applyTextSize, readTextSize, saveTextSize, TEXT_SIZES, type TextSize } from "../ui/textSize";
import type { BackupNote } from "../ui/backupNote";
import { otherTheme, readTheme, saveTheme, themeLabel, type Theme } from "../ui/theme";

declare global {
  interface Window {
    pricingHost?: PricingHost;
  }
}

const AREA_KEY = "controle.area";
/** Cópia de precificador/src feita por scripts/sync-pricing.mjs. */
const PRICING_URL = "precificador/index.html";

/** Abre na aba em que o programa foi fechado; sem escolha guardada, no Início. */
function savedArea(): Area {
  try {
    const saved = localStorage.getItem(AREA_KEY);
    return isArea(saved) ? saved : "inicio";
  } catch {
    return "inicio";
  }
}

/**
 * Um sistema só: Vendas e Ads e o Precificador na mesma janela. As duas áreas ficam montadas
 * depois de abertas, então trocar de área não perde rascunho nem posição de nenhuma delas.
 */
export function SystemAreas({ children }: { children: ReactNode }) {
  const [pricingBackup, setPricingBackup] = useState<PricingBackup>();
  const [area, setArea] = useState<Area>(savedArea);
  const [pricingOpened, setPricingOpened] = useState(area === "precificador");
  const [fromHome, setFromHome] = useState(false);
  const [consolidatedView, setConsolidatedView] = useState<ConsolidatedView | null>(null);
  const [theme, setTheme] = useState<Theme>(() => readTheme(localStorage));
  const themeNow = useRef(theme);
  themeNow.current = theme;
  const [backupNote, setBackupNote] = useState<BackupNote | null>(null);
  const [actions, setActions] = useState<SalesActions | null>(null);
  const actionsNow = useRef(actions);
  actionsNow.current = actions;
  const frame = useRef<HTMLIFrameElement>(null);
  const sales = useRef<HTMLDivElement>(null);

  const pricing = useRef<PricingApi | null>(null);
  /** Pedido para o Precificador atender assim que estiver pronto: a página dele abre depois da aba. */
  const pricingRequest = useRef<{ clientId: string | null; section?: "excel" | "backup" } | null>(null);
  /** Cliente que estava aberto lá quando a pessoa entrou: só uma troca feita lá volta para Vendas e Ads. */
  const pricingClientOnEntry = useRef<string | null>(null);
  /** Saída que espera a pessoa decidir o que fazer com o que está pendente no Precificador. */
  const [exit, setExit] = useState<{ to: "close" | (() => void); pending: PricingPending } | null>(null);
  const [palette, setPalette] = useState(false);
  /** A página é uma só: cada aba volta à altura em que foi deixada. */
  const scrolls = useRef<Partial<Record<Area, number>>>({});
  const [closeError, setCloseError] = useState(false);
  const finishing = useRef(false);
  const backupDone = useRef(Promise.resolve());
  const releaseBackup = useRef<(() => void) | null>(null);

  async function finishClose(keep = false) {
    if (finishing.current) return;
    finishing.current = true;
    try {
      window.pricingHost?.onLeave?.();
      await backupDone.current;
      // Se houve edição enquanto a cópia terminava, confira novamente antes de fechar.
      const latest = pricing.current?.pending?.();
      if (latest?.count && (!keep || !latest.canKeep)) {
        setExit({ to: "close", pending: latest });
        return;
      }
      await invoke("pricing_close", { resume: true });
    } catch {
      setCloseError(true);
    } finally {
      finishing.current = false;
    }
  }

  useEffect(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    if (isTauri()) {
      void listen("pricing-close-request", () => {
        if (disposed || finishing.current) return;
        const pending = pricing.current?.pending?.();
        if (pending?.count) setExit({ to: "close", pending });
        else void finishClose();
      })
        .then(async stop => {
          if (disposed) {
            stop();
            return;
          }
          unsubscribe = stop;
          await invoke("pricing_close", { resume: false });
        })
        .catch(() => setCloseError(true));
    }
    window.pricingHost = {
      theme: () => themeNow.current,
      shortcut: () => setPalette(true),
      ...catalogBridge,
      ...createPricingHost({
        native: isTauri(),
        save: async (name, content) => {
          try {
            const path = await invoke<string>("save_pricing_file", { name, content });
            setPricingBackup(previous => (previous === "protected-failed" ? undefined : previous));
            return path;
          } catch (error) {
            setPricingBackup("protected-failed");
            throw error;
          }
        },
        onPending: pending => {
          if (pending)
            backupDone.current = new Promise<void>(resolve => {
              releaseBackup.current = resolve;
            });
          const release = releaseBackup.current;
          void invoke("set_backup_pending", { pending })
            .catch(() => setPricingBackup("failed"))
            .finally(() => {
              if (!pending) release?.();
            });
        },
        onDaily: result => {
          if (result !== "already-done") setPricingBackup(result === "done" ? new Date() : "failed");
        },
        onRegister: api => {
          // Se a cópia falhar, o próprio Precificador avisa.
          if (isTauri() && api.hasSavedBase?.() !== false) {
            setPricingBackup("saving");
            void runDailyPricingBackup(api, localStorage, calendarDayFromDate(new Date()))
              .then(result =>
                setPricingBackup(result === "failed" ? "failed" : result === "done" ? new Date() : undefined),
              )
              .catch(() => setPricingBackup("failed"));
          }
          pricing.current = api;
          attendPricing();
        },
      }),
    };
    return () => {
      disposed = true;
      unsubscribe?.();
      pricing.current = null;
      delete window.pricingHost;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    pricing.current?.setTheme?.(theme);
  }, [theme]);
  useEffect(() => {
    try {
      localStorage.setItem(AREA_KEY, area);
    } catch {
      /* a próxima abertura volta ao Início */
    }
  }, [area]);

  /** Abre no Precificador o cliente pedido, pelo vínculo do cadastro unificado. */
  function attendPricing() {
    const api = pricing.current;
    const request = pricingRequest.current;
    if (!api || !request) return;
    pricingRequest.current = null;
    const pricingId = catalogBridge.catalog()?.find(client => client.id === request.clientId)?.pricingId;
    if (pricingId) api.openClient?.(pricingId);
    if (request.section) api.openSection?.(request.section);
    pricingClientOnEntry.current = api.activeClient?.() ?? null;
  }

  /** O cliente trocado no Precificador continua aberto ao voltar para Vendas e Ads. */
  function followPricingClient() {
    const now = pricing.current?.activeClient?.() ?? null;
    if (now === null || now === pricingClientOnEntry.current) return;
    const client = catalogBridge.catalog()?.find(entry => entry.pricingId === now);
    if (client) actionsNow.current?.followClient(client.id);
  }

  function openPricing(clientId?: string, section?: "excel" | "backup") {
    pricingRequest.current = {
      clientId: clientId ?? actionsNow.current?.activeClientId ?? null,
      ...(section ? { section } : {}),
    };
    navigate("precificador");
  }

  function openPricingBackup() {
    if (area === "precificador") pricing.current?.openSection?.("backup");
    else openPricing(undefined, "backup");
  }

  function changeTheme() {
    const next = otherTheme(themeNow.current);
    setTheme(next);
    saveTheme(localStorage, next);
  }

  /** Sai do Precificador só depois de a pessoa decidir o que fazer com as alterações pendentes. */
  function leave(go: () => void) {
    const pending = area === "precificador" ? pricing.current?.pending?.() : undefined;
    if (pending?.count) setExit({ to: go, pending });
    else go();
  }

  function choose(next: Area) {
    if (next === "precificador") {
      if (area !== next) openPricing();
      else navigate(next);
    } else leave(() => navigate(next));
  }

  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = event => {
    const shortcut = shortcutOf(event);
    if (!shortcut) return;
    event.preventDefault();
    if (document.querySelector("dialog[open]")) return;
    if (shortcut === "palette") setPalette(true);
    else if (area === "precificador") pricing.current?.save?.();
    else actionsNow.current?.save();
  };
  useEffect(() => {
    const press = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  const commands = () =>
    buildCommands(
      {
        clients: actions?.clients ?? [],
        activeClientId: actions?.activeClientId ?? null,
        theme,
        canExport: actions?.canExport ?? false,
        canImport: actions?.canImport ?? false,
      },
      {
        go: choose,
        openClient: id => leave(() => actionsNow.current?.openClient(id)),
        openPricing: id => openPricing(id, "excel"),
        quickEntry: id => leave(() => actionsNow.current?.openQuickEntry(id)),
        weekly: () => leave(() => actionsNow.current?.openWeekly()),
        changeTheme,
        exportBackup: () => actionsNow.current?.exportBackup(),
        importBackup: () => document.getElementById(BACKUP_FILE_INPUT)?.click(),
        pricingBackup: openPricingBackup,
      },
    );

  function decide(action: "save" | "keep" | "edit") {
    if (!exit) return;
    setExit(null);
    const api = pricing.current;
    if (action === "edit" || !api || !resolveExit(api, action)) {
      navigate("precificador");
      return;
    }
    if (exit.to === "close") void finishClose(action === "keep");
    else exit.to();
  }

  function navigate(next: Area, view: ConsolidatedView | null = null) {
    if (next === "consolidado" && area !== next) {
      setFromHome(area === "inicio");
      setConsolidatedView(view);
    }
    if (area === "precificador" && next !== area) followPricingClient();
    scrolls.current[area] = window.scrollY;
    setArea(next);
    if (next === "precificador") {
      setPricingOpened(true);
      pricing.current?.refreshCatalog?.();
      attendPricing();
    }
    window.requestAnimationFrame(() => {
      const target =
        next === "precificador"
          ? frame.current
          : sales.current?.querySelector<HTMLElement>("main[tabindex='-1'], h1[tabindex='-1']");
      target?.focus({ preventScroll: true });
      if (next !== area) window.scrollTo(0, scrolls.current[next] ?? 0);
    });
  }

  const areas = useMemo<Areas>(
    () => ({
      current: area,
      home: area === "inicio",
      consolidated: area === "consolidado",
      fromHome,
      pricingBackup,
      consolidatedView,
      openConsolidated: view => navigate("consolidado", view ?? null),
      openSales: () => setArea("vendas"),
      openPricing: clientId => openPricing(clientId, "excel"),
      reportBackup: setBackupNote,
      register: setActions,
    }),
    [area, fromHome, pricingBackup, consolidatedView],
  );

  return (
    <div className="system-shell" data-area={area}>
      <ConfirmDialog
        open={exit !== null}
        title={exit?.to === "close" ? "Salvar antes de fechar?" : "Salvar antes de sair do Precificador?"}
        description={exit ? exitDescription(exit.pending) : ""}
        cancelLabel="Continuar editando"
        confirmLabel={exit?.to === "close" ? "Salvar tudo e fechar" : "Salvar tudo e continuar"}
        onConfirm={() => decide("save")}
        onCancel={() => decide("edit")}
        alternative={
          exit?.pending.canKeep
            ? {
                label: exit.to === "close" ? "Fechar mantendo rascunhos" : "Sair mantendo rascunhos",
                onChoose: () => decide("keep"),
              }
            : undefined
        }
      />
      {palette && <CommandPalette commands={commands()} onClose={() => setPalette(false)} />}
      {closeError && <p role="alert">Não foi possível confirmar o fechamento. Salve as alterações antes de sair.</p>}
      <nav className="system-areas" aria-label="Áreas do sistema">
        <div className="system-areas__choices" role="group" aria-label="Área">
          {AREAS.map(item => (
            <button
              key={item.id}
              id={`area-${item.id}`}
              type="button"
              aria-pressed={area === item.id}
              title={item.role}
              onClick={() => choose(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="system-areas__tools">
          <button
            type="button"
            className="system-search"
            title="Ir para um cliente, uma área ou uma ação"
            onClick={() => setPalette(true)}
          >
            <span>Ir para…</span> <kbd>Ctrl K</kbd>
          </button>
          <BackupMenu
            note={backupNote}
            pricing={pricingBackup}
            canExport={actions?.canExport ?? false}
            canImport={actions?.canImport ?? false}
            onExport={() => actions?.exportBackup()}
            onImport={file => actions?.importBackup(file)}
            onPricing={openPricingBackup}
          />
          <button
            type="button"
            className="system-theme"
            aria-pressed={theme === "dark"}
            title="Alternar entre tema escuro e claro"
            onClick={changeTheme}
          >
            {themeLabel(theme)}
          </button>
          {isTauri() && <TextSizeChoice />}
        </div>
      </nav>
      {/* Vendas e Ads esconde as próprias telas: avisos e confirmações continuam à vista no Precificador. */}
      <div ref={sales}>
        <AreasContext.Provider value={areas}>{children}</AreasContext.Provider>
      </div>
      {pricingOpened && (
        <iframe
          ref={frame}
          className="system-areas__frame"
          title="Precificador"
          src={PRICING_URL}
          hidden={area !== "precificador"}
        />
      )}
    </div>
  );
}

/** Aumenta o texto das duas áreas e volta assim na próxima abertura. */
function TextSizeChoice() {
  const [size, setSize] = useState<TextSize>(() => readTextSize(localStorage));
  useEffect(() => {
    void applyTextSize(size).catch(() => {
      /* o programa segue no tamanho normal */
    });
  }, [size]);
  return (
    <label className="text-size" title="Tamanho do texto">
      <span>Tamanho do texto</span>
      <select
        className="control"
        value={size}
        onChange={event => {
          const next = event.target.value as TextSize;
          setSize(next);
          saveTextSize(localStorage, next);
        }}
      >
        {TEXT_SIZES.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
