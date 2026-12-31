import { beforeEach, describe, expect, it, vi } from "vitest";
import { logEvent } from "./eventLog";

const native = vi.hoisted(() => ({ isTauri: vi.fn(), invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: native.isTauri, invoke: native.invoke }));

beforeEach(() => {
  vi.resetAllMocks();
  native.isTauri.mockReturnValue(true);
  native.invoke.mockResolvedValue(undefined);
});

describe("registro local de eventos", () => {
  it("envia o evento com os campos como chave=valor", async () => {
    await logEvent("mes-salvo", { clientes: 2, meses: 14 });
    expect(native.invoke).toHaveBeenCalledWith("log_event", {
      event: "mes-salvo",
      detail: "clientes=2 meses=14",
    });
  });

  it("motivos com espaço vão entre aspas", async () => {
    await logEvent("operacao-falha", { operacao: "excluir-mes", motivo: "O armazenamento está cheio." });
    expect(native.invoke.mock.calls[0]![1].detail).toBe('operacao=excluir-mes motivo="O armazenamento está cheio."');
  });

  it("não faz nada na versão navegador e nunca quebra a tela", async () => {
    native.isTauri.mockReturnValue(false);
    await logEvent("abertura");
    expect(native.invoke).not.toHaveBeenCalled();
    native.isTauri.mockReturnValue(true);
    native.invoke.mockRejectedValue(new Error("ipc"));
    await expect(logEvent("abertura")).resolves.toBeUndefined();
  });
});
