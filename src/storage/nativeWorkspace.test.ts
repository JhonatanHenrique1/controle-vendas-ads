import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  compareBackupContent,
  createDailyBackupQueue,
  readLatestBackup,
  saveDailyBackup,
  saveRawQuarantine,
  saveSnapshotBefore,
} from "./nativeWorkspace";
import { emptyWorkspace, exportWorkspace, parseWorkspace } from "./workspaceFormat";

const v2 = JSON.stringify({
  app: "controle-vendas-ads",
  schemaVersion: 2,
  exportedAt: "2026-10-30T15:31:19.000Z",
  clients: [{ id: "a", name: "A" }],
  records: [{ clientId: "a", year: 2026, month: 10, pairsSold: 10, revenueCents: 100, adsSpendCents: 5 }],
});
const at = new Date(2026, 9, 30);

const native = vi.hoisted(() => ({ isTauri: vi.fn(() => true), invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: native.isTauri, invoke: native.invoke }));
beforeEach(() => void native.invoke.mockReset());

describe("arquivos gravados e lidos pelo programa", () => {
  const now = new Date(2026, 9, 27, 16, 23, 5);
  it("cópia do dia leva a data local e a base inteira", async () => {
    const parsed = parseWorkspace(v2);
    if (!parsed.ok) throw Error(parsed.reason);
    await saveDailyBackup(parsed.base, now);
    const [command, args] = native.invoke.mock.calls[0]!;
    expect(command).toBe("save_auto_backup");
    expect(args.day).toBe("2026-10-27");
    expect(parseWorkspace(args.content)).toMatchObject({ ok: true, base: parsed.base });
  });
  it("cópia antes de excluir e quarentena enviam o texto sem alterar nada", async () => {
    const raw = '{"clients":[1,  2]\r\n} ção';
    await saveSnapshotBefore(raw, "excluir-cliente", now);
    await saveRawQuarantine(raw, now);
    expect(native.invoke.mock.calls).toEqual([
      ["save_snapshot", { stamp: "2026-10-27-162305", reason: "excluir-cliente", content: raw }],
      ["save_quarantine", { stamp: "2026-10-27-162305", raw }],
    ]);
  });
  it("lê a cópia mais recente como nome, data e conteúdo", async () => {
    native.invoke
      .mockResolvedValueOnce(["controle-vendas-ads-backup-2026-10-27.json", 1_793_128_985_000, "{}"])
      .mockResolvedValueOnce(null);
    expect(await readLatestBackup()).toEqual({
      fileName: "controle-vendas-ads-backup-2026-10-27.json",
      modifiedAt: new Date(1_793_128_985_000),
      content: "{}",
    });
    expect(native.invoke).toHaveBeenCalledWith("read_latest_backup");
    expect(await readLatestBackup()).toBeNull();
  });
});

describe("conferência com o último backup em arquivo", () => {
  const base = (() => {
    const r = parseWorkspace(v2);
    if (!r.ok) throw Error(r.reason);
    return r.base;
  })();
  it("backup antigo v2 com os mesmos dados é igual à base migrada", () => {
    expect(compareBackupContent(base, "f.json", at, v2)).toEqual({
      status: "same",
      fileName: "f.json",
      modifiedAt: at,
    });
  });
  it("backup v3 exportado é igual, apesar da data de exportação", () => {
    expect(compareBackupContent(base, "f.json", at, exportWorkspace(base)).status).toBe("same");
  });
  it("um centavo diferente conta como diferente; conteúdo inválido é ilegível", () => {
    expect(compareBackupContent(base, "f.json", at, v2.replace('"adsSpendCents":5', '"adsSpendCents":6')).status).toBe(
      "different",
    );
    expect(compareBackupContent(base, "f.json", at, "{")).toEqual({
      status: "unreadable",
      fileName: "f.json",
      content: "{",
    });
  });
  it("data de corte diferente também conta como diferente", () => {
    const withCut = { ...base, records: base.records.map(r => ({ ...r, throughDay: 9 })) };
    expect(compareBackupContent(withCut, "f.json", at, v2).status).toBe("different");
  });
  it("oferece restauração quando a base local está ilegível, inclusive com BOM no arquivo", () => {
    expect(compareBackupContent(null, "f.json", at, "\ufeff" + v2)).toMatchObject({
      status: "different",
      backup: base,
    });
  });
});

describe("fila de gravação do backup", () => {
  it("grava a primeira e a última alteração mesmo quando o disco demora", async () => {
    let complete!: () => void;
    const first = new Promise<void>(resolve => {
      complete = resolve;
    });
    const base = emptyWorkspace();
    const newest = { ...base, clients: [{ id: "final", name: "Final" }] };
    const write = vi.fn().mockReturnValueOnce(first).mockResolvedValue(undefined);
    const report = vi.fn();
    const queue = createDailyBackupQueue(write, report);
    queue.enqueue(base, "1");
    queue.enqueue(base, "2");
    queue.enqueue(newest, "3");
    expect(write.mock.calls).toEqual([[base]]);
    complete();
    await vi.waitFor(() => expect(report).toHaveBeenCalledTimes(2));
    expect(write.mock.calls).toEqual([[base], [newest]]);
    queue.enqueue(newest, "3");
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("permite repetir o mesmo backup após uma falha de disco", async () => {
    const base = emptyWorkspace();
    const write = vi.fn().mockRejectedValueOnce("Disco cheio").mockResolvedValue(undefined);
    const report = vi.fn();
    const queue = createDailyBackupQueue(write, report);
    queue.enqueue(base, "v3");
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith({ status: "failed", reason: "Disco cheio" }));
    queue.enqueue(base, "v3");
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith({ status: "saved", at: expect.any(Date) }));
    expect(write).toHaveBeenCalledTimes(2);
  });
});
