import type { MonthlyRecord } from "./record";

export type Client = { readonly id: string; readonly name: string };
export type ClientRecord = MonthlyRecord & { readonly clientId: string };
export type ClientBase = {
  readonly clients: readonly Client[];
  readonly records: readonly ClientRecord[];
};
