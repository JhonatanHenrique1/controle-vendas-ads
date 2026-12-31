import { isTauri } from "@tauri-apps/api/core";

/** "1 lançamento", "2 lançamentos". */
export const count = (total: number, one: string, many: string): string => `${total} ${total === 1 ? one : many}`;

export const BACKUP_FOLDER = "Documentos\\Controle de Vendas e Ads";

/** Onde os dados ficam: o programa instalado não é um navegador para quem usa. */
export const storagePlace = (): string => (isTauri() ? "neste computador" : "neste navegador");
/** Onde fica a cópia feita antes de excluir ou substituir. */
export const safetyPlace = (): string => (isTauri() ? `em ${BACKUP_FOLDER}` : "neste navegador");
/** O que fazer quando o armazenamento não abre. */
export const unavailableHelp = (): string =>
  isTauri()
    ? `Feche e abra o programa. Se continuar, use Importar backup com o arquivo mais recente de ${BACKUP_FOLDER}.`
    : "Para salvar, abra a página fora da janela anônima ou permita dados de sites nas configurações do navegador.";
