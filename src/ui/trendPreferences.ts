import type { TrendBar, TrendLine } from "../domain/trend";
import { getBrowserStorage } from "../storage/base";

/** Só a aparência do gráfico: fica fora da base de dados e do backup. */
export const TREND_KEY = "controle-vendas-ads:grafico";

export type TrendPreferences = {
  readonly bars: TrendBar;
  /** `null` enquanto ninguém escolheu: a linha segue a unidade do teto. */
  readonly line: TrendLine | null;
  readonly average: boolean;
  /** Barra de contorno com o mesmo mês do ano anterior. */
  readonly yearAgo: boolean;
};

export const TREND_BARS: readonly { id: TrendBar; label: string }[] = [
  { id: "revenue", label: "Faturamento" },
  { id: "pairs", label: "Pares vendidos" },
  { id: "ads", label: "Gasto em Ads" },
  { id: "ticket", label: "Ticket médio" },
];
export const TREND_LINES: readonly { id: TrendLine; label: string }[] = [
  { id: "perPair", label: "Ads por par" },
  { id: "share", label: "Ads em %" },
  { id: "roas", label: "Retorno s/ Ads" },
  { id: "ticket", label: "Ticket médio" },
  { id: "none", label: "Ocultar" },
];

const DEFAULTS: TrendPreferences = { bars: "revenue", line: null, average: false, yearAgo: false };

export function readTrendPreferences(storage: Pick<Storage, "getItem"> | null): TrendPreferences {
  try {
    const saved = JSON.parse(storage?.getItem(TREND_KEY) ?? "{}") as Partial<Record<keyof TrendPreferences, unknown>>;
    return {
      bars: TREND_BARS.find(item => item.id === saved.bars)?.id ?? DEFAULTS.bars,
      line: TREND_LINES.find(item => item.id === saved.line)?.id ?? DEFAULTS.line,
      average: saved.average === true,
      yearAgo: saved.yearAgo === true,
    };
  } catch {
    return DEFAULTS;
  }
}

/** Sem espaço ou sem permissão, a escolha vale só até fechar a tela. */
export function saveTrendPreferences(storage: Pick<Storage, "setItem"> | null, preferences: TrendPreferences): void {
  try {
    storage?.setItem(TREND_KEY, JSON.stringify(preferences));
  } catch {
    /* preferência de aparência: não vale interromper a tela */
  }
}

export type TrendPreferencesStore = {
  readonly get: () => TrendPreferences;
  readonly choose: (change: Partial<TrendPreferences>) => void;
  readonly subscribe: (listener: () => void) => () => void;
};

/** Uma escolha só para todos os gráficos abertos. Abrir a tela não grava nada; só uma escolha grava. */
export function trendPreferencesStore(
  storage: () => Pick<Storage, "getItem" | "setItem"> | null,
  initial: Partial<TrendPreferences> = {},
): TrendPreferencesStore {
  let current: TrendPreferences | null = null;
  const listeners = new Set<() => void>();
  const get = () => (current ??= { ...readTrendPreferences(storage()), ...initial });
  return {
    get,
    choose(change) {
      current = { ...get(), ...change };
      saveTrendPreferences(storage(), current);
      listeners.forEach(listener => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** O gráfico de Vendas e Ads e o do Consolidado ficam abertos juntos e mostram as mesmas métricas. */
export const sharedTrendPreferences = trendPreferencesStore(getBrowserStorage);
