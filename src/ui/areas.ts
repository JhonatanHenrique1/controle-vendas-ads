import { createContext, useContext } from "react";
import type { Client } from "../domain/client";
import type { RangeMode } from "../domain/consolidated";
import type { Area } from "./areaRoles";
import type { BackupNote } from "./backupNote";

export type PricingBackup = "saving" | "failed" | "protected-failed" | Date;
/** Recorte com que o Consolidado abre quando se chega por um atalho de outra tela. */
export type ConsolidatedView = { readonly mode?: RangeMode; readonly clientId?: string };

/** O que a barra do topo, a paleta de comandos e o Precificador pedem a Vendas e Ads. */
export type SalesActions = {
  readonly clients: readonly Client[];
  readonly activeClientId: string | null;
  readonly canExport: boolean;
  readonly canImport: boolean;
  exportBackup(): void;
  importBackup(file: File): void;
  /** Abre o cliente na tela mensal. */
  openClient(clientId: string): void;
  openQuickEntry(clientId: string): void;
  openWeekly(): void;
  /** Cliente que ficou aberto no Precificador. Com edição não salva em Vendas e Ads, nada é trocado. */
  followClient(clientId: string): void;
  /** Ctrl+S na tela visível. */
  save(): void;
};

/** Aba aberta no topo. "Início", "Vendas e Ads" e "Consolidado" têm os mesmos dados e rascunhos. */
export type Areas = {
  readonly current: Area;
  readonly pricingBackup?: PricingBackup | undefined;
  readonly home: boolean;
  readonly consolidated?: boolean;
  readonly fromHome?: boolean;
  readonly openConsolidated?: (view?: ConsolidatedView) => void;
  readonly consolidatedView?: ConsolidatedView | null;
  readonly openSales: () => void;
  /** Abre o Precificador; com cliente, já na planilha dele. */
  readonly openPricing?: (clientId?: string) => void;
  /** Vendas e Ads informa a situação do backup, que aparece na barra do topo. */
  readonly reportBackup?: (note: BackupNote | null) => void;
  readonly register?: (actions: SalesActions | null) => void;
};

export const AreasContext = createContext<Areas>({ current: "vendas", home: false, openSales: () => {} });
export const useAreas = (): Areas => useContext(AreasContext);
