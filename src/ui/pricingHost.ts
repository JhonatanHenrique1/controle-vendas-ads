import { invoke } from "@tauri-apps/api/core";
import { calendarDayFromDate, periodKey, type CalendarDay } from "../domain/period";

/** O que o Precificador (quadro dentro do app) entrega ao se registrar. */
export type PricingPending = {
  count: number;
  clients: { id: string; name: string; count: number }[];
  canKeep: boolean;
};
export type PricingApi = {
  refreshCatalog?: () => void;
  /** A barra do topo trocou o tema: o Precificador acompanha. */
  setTheme?: (theme: "dark" | "light") => void;
  hasSavedBase?: () => boolean;
  pending?: () => PricingPending;
  saveAll?: () => boolean;
  /** Ctrl+S com o foco fora da planilha: salva só o cliente aberto. */
  save?: () => boolean;
  hasPending(): boolean;
  /** Identificador, no Precificador, do cliente da planilha aberta. */
  activeClient?: () => string | null;
  /** Abre a planilha do cliente; `false` se ele não existe ou a troca não é possível agora. */
  openClient?: (id: string) => boolean;
  openSection?: (section: "excel" | "clientes" | "backup") => void;
  /** Há algo gravado que ainda não está em nenhum backup? */
  changedSinceBackup(): boolean;
  /** Grava uma cópia sem aviso na tela; `null` quando não há cópia possível. */
  automaticBackup(name: string): Promise<string | null>;
};

/** Objeto que o Precificador procura em `window.parent.pricingHost`. */
export type PricingHost = {
  catalog?: () => { id: string; name: string; pricingId: string }[] | null;
  createClient?: (name: string) => string;
  renameClient?: (id: string, name: string) => unknown;
  adoptClient?: (pricingId: string, name: string) => Promise<unknown>;
  /** Cópia manual ou de segurança: nunca substitui outro arquivo. */
  saveFile?: (name: string, text: string) => Promise<string>;
  /** Arquivo automático do dia: substitui o do mesmo dia. */
  saveDailyFile?: (name: string, text: string) => Promise<string>;
  /**
   * Chamado antes de excluir, importar ou começar vazio: a próxima gravação do arquivo do dia guarda
   * à parte, num arquivo que nunca é trocado, o que estava nele.
   */
  keepPrevious?: () => void;
  readLatestBackup?: () => Promise<{ file: string; content: string } | null>;
  /** O Precificador gravou: o backup do dia é refeito depois de uma pausa nas gravações. */
  onSave?: () => void;
  /** A tela vai sair: o backup que estava esperando é feito na hora. */
  onLeave?: () => void;
  /** Tema escolhido na barra do topo; com ele, o Precificador esconde o próprio botão de tema. */
  theme?: () => "dark" | "light";
  /** Atalho apertado dentro da planilha que pertence à barra do topo. */
  shortcut?: (name: "palette") => void;
  register(api: PricingApi): void;
};

export const AUTO_BACKUP_KEY = "controle.precificador.backup-automatico";
/** Existe só entre o pedido de guardar o arquivo anterior e a gravação que o atende. */
export const KEEP_PREVIOUS_KEY = "controle.precificador.guardar-anterior";
/** Curto de propósito: quem salva e fecha a janela em seguida não espera o backup. */
export const BACKUP_DELAY = 1000;

/**
 * No programa instalado, os arquivos do Precificador vão para a pasta de backups do app.
 * Na versão navegador só existe `register` e o Precificador baixa os arquivos como sempre.
 */
export function createPricingHost(options: {
  native: boolean;
  save: (name: string, text: string) => Promise<string>;
  onRegister: (api: PricingApi) => void;
  onPending?: (pending: boolean) => void;
  onDaily?: (result: "done" | "already-done" | "failed") => void;
  saveDaily?: (name: string, text: string, keepPrevious: boolean) => Promise<string>;
  /** [nome do arquivo, modificação em ms, conteúdo] */
  readLatest?: () => Promise<[string, number, string] | null>;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  today?: () => CalendarDay;
}): PricingHost {
  if (!options.native) return { register: options.onRegister };
  const {
    saveDaily = (name, content, keepPrevious) => invoke<string>("save_pricing_daily", { name, content, keepPrevious }),
    readLatest = () => invoke<[string, number, string] | null>("read_latest_pricing"),
    today = () => calendarDayFromDate(new Date()),
  } = options;
  const storage = () => options.storage ?? localStorage;
  let pricing: PricingApi | null = null;
  // Pedidos desta sessão: valem mesmo com o armazenamento cheio, e um pedido feito durante uma
  // gravação não é dado como atendido por ela.
  let asked = 0;
  let served = 0;
  const backup = createDelayedBackup(async () => {
    if (pricing) {
      const result = await runDailyPricingBackup(pricing, storage(), today()).catch(() => "failed" as const);
      options.onDaily?.(result);
    }
  }, options.onPending);
  return {
    saveFile: options.save,
    saveDailyFile: async (name, text) => {
      const now = asked;
      const keep = now > served || storage().getItem(KEEP_PREVIOUS_KEY) !== null;
      const where = await saveDaily(name, text, keep);
      if (keep && now === asked) {
        served = now;
        storage().removeItem(KEEP_PREVIOUS_KEY);
      }
      return where;
    },
    keepPrevious: () => {
      asked++;
      try {
        storage().setItem(KEEP_PREVIOUS_KEY, "1");
      } catch {
        /* vale só até fechar */
      }
    },
    readLatestBackup: async () => {
      const latest = await readLatest();
      return latest && { file: latest[0], content: latest[2] };
    },
    onSave: backup.request,
    onLeave: backup.flush,
    register: api => {
      pricing = api;
      options.onRegister(api);
    },
  };
}

/** Um backup por vez; gravações seguidas viram um só, com os dados da última. */
function createDelayedBackup(write: () => Promise<void>, pending?: (value: boolean) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing = false;
  let again = false;
  async function run() {
    clearTimeout(timer);
    timer = undefined;
    if (writing) {
      again = true;
      return;
    }
    writing = true;
    try {
      await write();
    } finally {
      writing = false;
      if (again) {
        again = false;
        void run();
      } else if (timer === undefined) pending?.(false);
    }
  }
  return {
    request() {
      if (!writing && timer === undefined) pending?.(true);
      clearTimeout(timer);
      timer = setTimeout(() => void run(), BACKUP_DELAY);
    },
    flush() {
      if (timer !== undefined) void run();
    },
  };
}

export function automaticBackupName(day: CalendarDay): string {
  return `precificador-backup-automatico-${periodKey(day)}-${String(day.day).padStart(2, "0")}.json`;
}

/**
 * Um arquivo por dia, refeito quando há algo fora dele ou um arquivo anterior a guardar. Se falhar,
 * o dia não é marcado e a próxima gravação ou abertura tenta de novo.
 */
export async function runDailyPricingBackup(
  api: PricingApi,
  storage: Pick<Storage, "getItem" | "setItem">,
  day: CalendarDay,
): Promise<"done" | "already-done" | "failed"> {
  const name = automaticBackupName(day);
  const asked = storage.getItem(KEEP_PREVIOUS_KEY) !== null;
  if (storage.getItem(AUTO_BACKUP_KEY) === name && !asked && !api.changedSinceBackup()) return "already-done";
  try {
    // Um arquivo de hoje que esta base não gravou pode ter dados mais novos: fica guardado à parte.
    if (storage.getItem(AUTO_BACKUP_KEY) !== name) storage.setItem(KEEP_PREVIOUS_KEY, "1");
    if ((await api.automaticBackup(name)) === null) return "failed";
    storage.setItem(AUTO_BACKUP_KEY, name);
    return "done";
  } catch {
    return "failed";
  }
}
