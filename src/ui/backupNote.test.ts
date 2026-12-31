import { describe, expect, it } from "vitest";
import { buildBackupNote } from "./backupNote";

const now = new Date(2026, 11, 31, 10, 0);
const daysAgo = (days: number, hour = 9) => new Date(2026, 11, 31 - days, hour, 5);

describe("situação do backup na barra do topo", () => {
  it("cópia de hoje mostra a hora, sem alerta", () => {
    expect(buildBackupNote({ status: "saved", at: daysAgo(0) }, true, null, now)).toMatchObject({
      text: "Backup automático salvo às 09:05",
      problem: false,
    });
  });

  it("cópia de outro dia mostra a data, para a hora não parecer de hoje", () => {
    expect(buildBackupNote({ status: "saved", at: daysAgo(3) }, true, null, now)).toMatchObject({
      text: "Backup automático de 28/12/2026",
      problem: false,
    });
  });

  it("no programa instalado, uma semana sem backup também pede atenção", () => {
    const note = buildBackupNote({ status: "saved", at: daysAgo(8) }, true, null, now)!;
    expect(note.problem).toBe(true);
    expect(note.text).toBe("Último backup em 23/12/2026");
    expect(note.title).toContain("mais de 7 dias");
  });

  it("exportar um backup tira o alerta: vale a cópia mais nova", () => {
    expect(buildBackupNote({ status: "saved", at: daysAgo(8) }, true, daysAgo(1).toISOString(), now)).toMatchObject({
      text: "Último backup exportado em 30/12/2026",
      problem: false,
    });
  });

  it("data de exportação estragada não derruba o aviso", () => {
    expect(buildBackupNote({ status: "saved", at: daysAgo(0) }, true, "ontem", now)).toMatchObject({ problem: false });
  });

  it("no navegador a regra da semana continua a mesma", () => {
    expect(buildBackupNote({ status: "off" }, true, daysAgo(2).toISOString(), now)!.problem).toBe(false);
    expect(buildBackupNote({ status: "off" }, true, daysAgo(9).toISOString(), now)!.problem).toBe(true);
    expect(buildBackupNote({ status: "off" }, false, null, now)).toBeNull();
  });
});
