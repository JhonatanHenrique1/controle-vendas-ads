import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportUnsavedChanges } from "./nativeWindow";

const native = vi.hoisted(() => ({ isTauri: vi.fn(), invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: native.isTauri, invoke: native.invoke }));

beforeEach(() => {
  vi.resetAllMocks();
  native.isTauri.mockReturnValue(true);
  native.invoke.mockResolvedValue(undefined);
});

describe("aviso de alterações não salvas ao programa", () => {
  it("não chama o programa na versão navegador", async () => {
    native.isTauri.mockReturnValue(false);
    await reportUnsavedChanges(true);
    expect(native.invoke).not.toHaveBeenCalled();
  });

  it("informa o estado atual do rascunho", async () => {
    await reportUnsavedChanges(true);
    await reportUnsavedChanges(false);
    expect(native.invoke).toHaveBeenNthCalledWith(1, "set_unsaved_changes", { unsaved: true });
    expect(native.invoke).toHaveBeenNthCalledWith(2, "set_unsaved_changes", { unsaved: false });
  });

  it("une as áreas do app: avisa enquanto qualquer uma tiver alteração pendente", async () => {
    await reportUnsavedChanges(false);
    await reportUnsavedChanges(true, "precificador");
    await reportUnsavedChanges(false);
    await reportUnsavedChanges(false, "precificador");
    expect(native.invoke.mock.calls.map(call => call[1])).toEqual([
      { unsaved: false },
      { unsaved: true },
      { unsaved: true },
      { unsaved: false },
    ]);
  });

  it("falha de comunicação não quebra a tela (o programa fecha direto)", async () => {
    native.invoke.mockRejectedValue(new Error("ipc"));
    await expect(reportUnsavedChanges(true)).resolves.toBeUndefined();
  });
});
