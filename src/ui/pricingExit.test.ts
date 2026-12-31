import { expect, it, vi } from "vitest";
import { exitDescription, resolveExit } from "./pricingExit";
import type { PricingApi } from "./pricingHost";

function editor(canKeep: boolean) {
  let count = 2;
  return {
    hasPending: () => count > 0,
    pending: () => ({ count, canKeep, clients: [{ id: "1", name: "Teste", count }] }),
    saveAll: vi.fn(() => {
      count = 0;
      return true;
    }),
    changedSinceBackup: () => false,
    automaticBackup: async () => null,
  } satisfies PricingApi;
}

it("manter preserva os rascunhos sem gravar preços", () => {
  const api = editor(true);
  expect(exitDescription(api.pending())).toContain("Teste (2)");
  expect(resolveExit(api, "keep")).toBe(true);
  expect(api.saveAll).not.toHaveBeenCalled();
  expect(api.hasPending()).toBe(true);
});
it("bloqueia a saída sem persistência e só libera depois de salvar", () => {
  const api = editor(false);
  expect(resolveExit(api, "keep")).toBe(false);
  api.saveAll.mockReturnValueOnce(false);
  expect(resolveExit(api, "save")).toBe(false);
  api.saveAll.mockReturnValueOnce(true);
  expect(resolveExit(api, "save")).toBe(false);
  expect(resolveExit(api, "save")).toBe(true);
});
