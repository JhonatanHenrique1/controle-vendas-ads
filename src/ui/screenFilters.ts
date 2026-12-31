import type { RangeMode } from "../domain/consolidated";
import type { HomeSort } from "../domain/homeStatus";

/** Filtros do Início e do Consolidado. Ficam fora da base: não entram em backup. */
const SORT_KEY = "controle.inicio.ordem";
const STORES_KEY = "controle.consolidado.filtros";
const SORTS: readonly HomeSort[] = ["registered", "urgency", "revenue", "drop", "adsShare"];
const MODES: readonly RangeMode[] = ["month", "three", "six", "twelve", "year", "days", "all"];

type Store = Pick<Storage, "getItem" | "setItem">;
/** O mês não é lembrado: ele acompanha a tela de onde a pessoa veio. */
export type StoreFilterChoice = {
  readonly mode: RangeMode;
  readonly closedOnly: boolean;
  /** `null` são todas as lojas, inclusive as que forem cadastradas depois. */
  readonly selection: ReadonlySet<string> | null;
};
export const STORE_DEFAULTS: StoreFilterChoice = { mode: "month", closedOnly: true, selection: null };

function read(storage: Store, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function save(storage: Store, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    /* só deixa de lembrar o filtro */
  }
}

export function readHomeSort(storage: Store): HomeSort {
  const saved = read(storage, SORT_KEY);
  return SORTS.find(sort => sort === saved) ?? "registered";
}
export const saveHomeSort = (storage: Store, sort: HomeSort): void => save(storage, SORT_KEY, sort);

export function readStoreFilters(storage: Store, stores: readonly string[]): StoreFilterChoice {
  const saved = read(storage, STORES_KEY) as { mode?: unknown; closedOnly?: unknown; selection?: unknown } | null;
  const list = Array.isArray(saved?.selection) ? saved.selection : [];
  const known = stores.filter(id => list.includes(id));
  return {
    mode: MODES.find(mode => mode === saved?.mode) ?? STORE_DEFAULTS.mode,
    closedOnly: typeof saved?.closedOnly === "boolean" ? saved.closedOnly : STORE_DEFAULTS.closedOnly,
    selection: known.length > 0 ? new Set(known) : null,
  };
}
export function saveStoreFilters(storage: Store, choice: StoreFilterChoice, stores: readonly string[]): void {
  const { selection } = choice;
  const all = selection === null || stores.every(id => selection.has(id));
  save(storage, STORES_KEY, {
    mode: choice.mode,
    closedOnly: choice.closedOnly,
    selection: all ? null : [...selection],
  });
}
