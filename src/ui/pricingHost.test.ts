import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTO_BACKUP_KEY,
  BACKUP_DELAY,
  KEEP_PREVIOUS_KEY,
  automaticBackupName,
  createPricingHost,
  runDailyPricingBackup,
  type PricingApi,
} from "./pricingHost";

const day = { year: 2026, month: 12, day: 4 };
const memory = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
};
const api = (result: Promise<string | null>, changed = false): PricingApi => ({
  hasPending: () => false,
  changedSinceBackup: () => changed,
  automaticBackup: vi.fn(() => result),
});

describe("ponte com o Precificador", () => {
  it("no programa instalado, o Precificador salva os arquivos pelo app", async () => {
    const save = vi.fn(async (name: string) => `C:\\Backups\\Precificador\\${name}`);
    const host = createPricingHost({ native: true, save, onRegister: () => {} });
    await expect(host.saveFile?.("precificador-backup-x.json", "{}")).resolves.toBe(
      "C:\\Backups\\Precificador\\precificador-backup-x.json",
    );
    expect(save).toHaveBeenCalledWith("precificador-backup-x.json", "{}");
  });

  it("na versão navegador, o Precificador continua baixando os arquivos sozinho", () => {
    const host = createPricingHost({ native: false, save: vi.fn(), onRegister: () => {} });
    expect(host.saveFile).toBeUndefined();
    expect(host.saveDailyFile).toBeUndefined();
    expect(host.readLatestBackup).toBeUndefined();
    expect(host.onSave).toBeUndefined();
  });

  it("entrega ao Precificador o último backup da pasta do app", async () => {
    const found = createPricingHost({
      native: true,
      save: vi.fn(),
      onRegister: () => {},
      readLatest: async () => ["precificador-backup-automatico-2026-12-13.json", 1_765_000_000_000, "{}"],
    });
    await expect(found.readLatestBackup?.()).resolves.toEqual({
      file: "precificador-backup-automatico-2026-12-13.json",
      content: "{}",
    });
    const nothing = createPricingHost({
      native: true,
      save: vi.fn(),
      onRegister: () => {},
      readLatest: async () => null,
    });
    await expect(nothing.readLatestBackup?.()).resolves.toBeNull();
  });

  it("repassa o registro do Precificador ao app", () => {
    const onRegister = vi.fn();
    const pricing = api(Promise.resolve(null));
    createPricingHost({ native: true, save: vi.fn(), onRegister }).register(pricing);
    expect(onRegister).toHaveBeenCalledWith(pricing);
  });

  it("nome do backup automático tem a data do dia", () => {
    expect(automaticBackupName(day)).toBe("precificador-backup-automatico-2026-12-04.json");
  });

  it("faz um backup automático por dia e tenta de novo se falhar", async () => {
    const storage = memory();
    const failing = api(Promise.reject(new Error("disco cheio")));
    await expect(runDailyPricingBackup(failing, storage, day)).resolves.toBe("failed");
    expect(storage.getItem(AUTO_BACKUP_KEY)).toBeNull();

    // Como a ponte real: o pedido de guardar o arquivo anterior some quando o do dia é gravado.
    const working = {
      ...api(Promise.resolve(null)),
      automaticBackup: vi.fn(async (name: string) => {
        storage.removeItem(KEEP_PREVIOUS_KEY);
        return name;
      }),
    };
    await expect(runDailyPricingBackup(working, storage, day)).resolves.toBe("done");
    expect(working.automaticBackup).toHaveBeenCalledWith("precificador-backup-automatico-2026-12-04.json");
    await expect(runDailyPricingBackup(working, storage, day)).resolves.toBe("already-done");
    expect(working.automaticBackup).toHaveBeenCalledTimes(1);
    await expect(runDailyPricingBackup(working, storage, { ...day, day: 5 })).resolves.toBe("done");
    expect(working.automaticBackup).toHaveBeenCalledTimes(2);
  });

  it("refaz o backup do dia na abertura se a última gravação ficou fora dele", async () => {
    const storage = memory();
    storage.setItem(AUTO_BACKUP_KEY, "precificador-backup-automatico-2026-12-04.json");
    const pricing = api(Promise.resolve("x"), true);
    await expect(runDailyPricingBackup(pricing, storage, day)).resolves.toBe("done");
    expect(pricing.automaticBackup).toHaveBeenCalledTimes(1);
  });

  it("sem cópia possível (histórico danificado ou versão navegador) não marca o dia", async () => {
    const storage = memory();
    await expect(runDailyPricingBackup(api(Promise.resolve(null)), storage, day)).resolves.toBe("failed");
    expect(storage.getItem(AUTO_BACKUP_KEY)).toBeNull();
  });
});

describe("guardar à parte o arquivo do dia", () => {
  const name = automaticBackupName(day);
  const withHost = (
    storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
    saveDaily: (name: string, text: string, keepPrevious: boolean) => Promise<string>,
  ) => createPricingHost({ native: true, save: vi.fn(), onRegister: () => {}, storage, saveDaily });

  it("só a primeira gravação depois do pedido guarda o arquivo anterior", async () => {
    const saveDaily = vi.fn(async (file: string) => file);
    const host = withHost(memory(), saveDaily);
    await host.saveDailyFile?.(name, "1");
    host.keepPrevious?.();
    await host.saveDailyFile?.(name, "2");
    await host.saveDailyFile?.(name, "3");
    expect(saveDaily.mock.calls).toEqual([
      [name, "1", false],
      [name, "2", true],
      [name, "3", false],
    ]);
  });

  it("o pedido continua depois de uma falha e depois de fechar o app", async () => {
    const storage = memory();
    const failing = withHost(storage, async () => {
      throw new Error("disco cheio");
    });
    failing.keepPrevious?.();
    await expect(failing.saveDailyFile?.(name, "1")).rejects.toThrow("disco cheio");
    const saveDaily = vi.fn(async (file: string) => file);
    const reopened = withHost(storage, saveDaily);
    await reopened.saveDailyFile?.(name, "1");
    await reopened.saveDailyFile?.(name, "2");
    expect(saveDaily.mock.calls.map(call => (call as unknown[])[2])).toEqual([true, false]);
  });

  it("um pedido feito durante a gravação vale para a seguinte", async () => {
    let finish: (where: string) => void = () => {};
    const saveDaily = vi.fn(
      (_file: string, _text: string, _keep: boolean) =>
        new Promise<string>(resolve => {
          finish = resolve;
        }),
    );
    const host = withHost(memory(), saveDaily);
    host.keepPrevious?.();
    const writing = host.saveDailyFile?.(name, "1");
    host.keepPrevious?.();
    finish(name);
    await writing;
    void host.saveDailyFile?.(name, "2");
    expect(saveDaily.mock.calls.map(call => call[2])).toEqual([true, true]);
  });

  it("com o armazenamento cheio, o pedido vale enquanto o app está aberto", async () => {
    const saveDaily = vi.fn(async (file: string) => file);
    const host = withHost(
      {
        ...memory(),
        setItem: () => {
          throw new Error("cheio");
        },
      },
      saveDaily,
    );
    host.keepPrevious?.();
    await host.saveDailyFile?.(name, "1");
    await host.saveDailyFile?.(name, "2");
    expect(saveDaily.mock.calls.map(call => (call as unknown[])[2])).toEqual([true, false]);
  });

  it("a primeira gravação do dia desta base guarda o arquivo que já existir", async () => {
    const storage = memory();
    const saveDaily = vi.fn(async (file: string) => file);
    const host = withHost(storage, saveDaily);
    const pricing = {
      ...api(Promise.resolve("x"), true),
      automaticBackup: (file: string) => host.saveDailyFile!(file, "1"),
    };
    await runDailyPricingBackup(pricing, storage, day);
    await runDailyPricingBackup(pricing, storage, day);
    expect(saveDaily.mock.calls.map(call => (call as unknown[])[2])).toEqual([true, false]);
  });

  it("pedido pendente refaz o arquivo do dia mesmo quando nada parece ter mudado", async () => {
    const storage = memory();
    storage.setItem(AUTO_BACKUP_KEY, name);
    withHost(storage, vi.fn()).keepPrevious?.();
    await expect(runDailyPricingBackup(api(Promise.resolve("x")), storage, day)).resolves.toBe("done");
  });
});

describe("backup depois de cada gravação", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function opened(automaticBackup: PricingApi["automaticBackup"], changed = true) {
    const days = { now: day };
    const pricing: PricingApi = {
      hasPending: () => false,
      changedSinceBackup: () => changed,
      automaticBackup: vi.fn(automaticBackup),
    };
    const host = createPricingHost({
      native: true,
      save: vi.fn(),
      onRegister: () => {},
      storage: memory(),
      today: () => days.now,
    });
    host.register(pricing);
    return { host, pricing, days };
  }

  it("protege o fechamento da primeira edição até a última tentativa, mesmo com erro", async () => {
    const pending = vi.fn(),
      done = vi.fn();
    const host = createPricingHost({
      native: true,
      save: vi.fn(),
      onRegister: vi.fn(),
      onPending: pending,
      onDaily: done,
      storage: memory(),
      today: () => day,
    });
    host.register({
      hasPending: () => false,
      changedSinceBackup: () => true,
      automaticBackup: async () => {
        throw Error("travado");
      },
    });
    host.onSave?.();
    host.onSave?.();
    expect(pending.mock.calls).toEqual([[true]]);
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY);
    expect(done).toHaveBeenCalledWith("failed");
    expect(pending.mock.calls).toEqual([[true], [false]]);
  });

  it("espera uma pausa e junta gravações seguidas em um arquivo só", async () => {
    const { host, pricing } = opened(async name => name);
    host.onSave?.();
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY - 1);
    host.onSave?.();
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY - 1);
    expect(pricing.automaticBackup).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(pricing.automaticBackup).toHaveBeenCalledTimes(1);
    expect(pricing.automaticBackup).toHaveBeenCalledWith("precificador-backup-automatico-2026-12-04.json");
  });

  it("ao sair, grava na hora o que estava esperando, e só se havia algo esperando", async () => {
    const { host, pricing } = opened(async name => name);
    host.onLeave?.();
    expect(pricing.automaticBackup).not.toHaveBeenCalled();
    host.onSave?.();
    host.onLeave?.();
    expect(pricing.automaticBackup).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY * 2);
    expect(pricing.automaticBackup).toHaveBeenCalledTimes(1);
  });

  it("uma gravação durante o backup é gravada em seguida, nunca ao mesmo tempo", async () => {
    let finish: (where: string) => void = () => {};
    const { host, pricing } = opened(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    host.onSave?.();
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY);
    host.onSave?.();
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY);
    expect(pricing.automaticBackup).toHaveBeenCalledTimes(1);
    finish("x");
    await vi.advanceTimersByTimeAsync(0);
    expect(pricing.automaticBackup).toHaveBeenCalledTimes(2);
  });

  it("virou o dia: a próxima gravação abre o arquivo novo", async () => {
    const { host, pricing, days } = opened(async name => name);
    host.onSave?.();
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY);
    days.now = { ...day, day: 5 };
    host.onSave?.();
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY);
    expect(pricing.automaticBackup).toHaveBeenLastCalledWith("precificador-backup-automatico-2026-12-05.json");
  });

  it("uma falha não impede o backup da gravação seguinte", async () => {
    const { host, pricing } = opened(async () => {
      throw new Error("disco cheio");
    });
    host.onSave?.();
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY);
    host.onSave?.();
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY);
    expect(pricing.automaticBackup).toHaveBeenCalledTimes(2);
  });
});
