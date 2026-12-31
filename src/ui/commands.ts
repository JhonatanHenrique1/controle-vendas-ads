import type { Client } from "../domain/client";
import { AREAS, type Area } from "./areaRoles";
import { otherTheme, type Theme } from "./theme";

export type CommandGroup = "Ir para" | "Clientes" | "Ações";
export type Command = {
  readonly id: string;
  readonly group: CommandGroup;
  readonly label: string;
  /** Para onde leva, quando o nome sozinho não diz. */
  readonly hint?: string;
  /** Só aparece quando a pessoa busca: um por cliente encheria a lista. */
  readonly onSearch?: boolean;
  readonly run: () => void;
};
export type CommandHandlers = {
  go(area: Area): void;
  openClient(clientId: string): void;
  openPricing(clientId: string): void;
  quickEntry(clientId: string): void;
  weekly(): void;
  changeTheme(): void;
  exportBackup(): void;
  importBackup(): void;
  pricingBackup(): void;
};
type State = {
  readonly clients: readonly Client[];
  readonly activeClientId: string | null;
  readonly theme: Theme;
  readonly canExport: boolean;
  readonly canImport: boolean;
};

export function buildCommands(state: State, on: CommandHandlers): Command[] {
  const { clients, activeClientId } = state;
  return [
    ...AREAS.map(({ id, label, role }): Command => ({
      id: `area-${id}`,
      group: "Ir para",
      label,
      hint: role,
      run: () => on.go(id),
    })),
    ...clients.map(({ id, name }): Command => ({
      id: `cliente-${id}`,
      group: "Clientes",
      label: name,
      hint: "Abrir em Vendas e Ads",
      run: () => on.openClient(id),
    })),
    ...clients.flatMap(({ id, name }): Command[] => [
      {
        id: `rapido-${id}`,
        group: "Ações",
        label: `Lançamento rápido de ${name}`,
        onSearch: id !== activeClientId,
        run: () => on.quickEntry(id),
      },
      {
        id: `precos-${id}`,
        group: "Ações",
        label: `Preços de ${name}`,
        hint: "Abrir no Precificador",
        onSearch: id !== activeClientId,
        run: () => on.openPricing(id),
      },
    ]),
    ...(clients.length > 0
      ? [{ id: "semanal", group: "Ações", label: "Controle semanal", run: () => on.weekly() } as const]
      : []),
    {
      id: "tema",
      group: "Ações",
      label: otherTheme(state.theme) === "dark" ? "Usar tema escuro" : "Usar tema claro",
      run: () => on.changeTheme(),
    },
    ...(state.canExport
      ? [{ id: "exportar", group: "Ações", label: "Exportar backup", run: () => on.exportBackup() } as const]
      : []),
    ...(state.canImport
      ? [{ id: "importar", group: "Ações", label: "Importar backup", run: () => on.importBackup() } as const]
      : []),
    { id: "backup-precos", group: "Ações", label: "Backup do Precificador", run: () => on.pricingBackup() },
  ];
}

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Todas as palavras digitadas precisam aparecer; quem começa pela busca vem primeiro. */
export function findCommands(commands: readonly Command[], query: string): Command[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands.filter(command => !command.onSearch);
  const rank = (label: string) =>
    label.startsWith(words[0]!) ? 0 : label.split(/\s+/).some(part => part.startsWith(words[0]!)) ? 1 : 2;
  return commands
    .map(command => ({ command, label: plain(command.label) }))
    .filter(({ label }) => words.every(word => label.includes(word)))
    .sort((a, b) => rank(a.label) - rank(b.label))
    .map(({ command }) => command);
}

type Keys = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;
export function shortcutOf(event: Keys): "palette" | "save" | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return null;
  const key = event.key.toLowerCase();
  return key === "k" ? "palette" : key === "s" ? "save" : null;
}
