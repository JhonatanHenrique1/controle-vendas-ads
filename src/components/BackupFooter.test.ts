import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { BackupFooter, backupTime } from "./BackupFooter";

it("mostra a data real e distingue hoje de um dia anterior", () => {
  const at = new Date(2026, 11, 18, 9, 15);
  expect(backupTime(at, at)).toContain("hoje 09:15");
  expect(backupTime(at, new Date(2026, 11, 19))).toContain("18/12/2026");
});

it("separa os alertas de cada área e oferece nova tentativa", () => {
  const html = renderToStaticMarkup(
    createElement(BackupFooter, {
      state: { status: "failed", reason: "travado" },
      pricing: "protected-failed",
      retry: () => {},
    }),
  );
  expect(html).toContain("Backup automático falhou");
  expect(html).toContain("Tentar novamente");
  expect(html).toContain("Falha ao gravar a cópia de segurança");
  expect(html.match(/backup-note--problem/g)).toHaveLength(2);
});

it("não apresenta uma confirmação falsa no navegador ou durante a revisão", () => {
  for (const status of ["off", "checking", "ready"] as const) {
    const html = renderToStaticMarkup(
      createElement(BackupFooter, {
        state: { status },
        pricing: undefined,
        retry: () => {},
      }),
    );
    expect(html).not.toContain("OK");
  }
});
