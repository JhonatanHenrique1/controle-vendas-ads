export const BACKUP_APP = "controle-vendas-ads";
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

const pad = (value: number) => String(value).padStart(2, "0");

/** "2026-10-27", na data local. */
export function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "2026-10-27-162305", na hora local: nome das cópias tiradas antes de excluir ou importar. */
export function localStampKey(date: Date): string {
  return `${localDayKey(date)}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function backupFileName(date: Date): string {
  return `${BACKUP_APP}-backup-${localDayKey(date)}.json`;
}
