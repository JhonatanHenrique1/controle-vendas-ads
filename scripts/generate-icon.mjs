// Gera os ícones do programa a partir de scripts/icon-source.png (1024 px, fundo transparente).
// O desenho fica em scripts/icon.svg. O PNG foi gerado dele no Edge, porque o "R$" usa a fonte
// Segoe UI do Windows.
// Saída: src-tauri/icons, scripts/icon.ico (atalho da versão navegador) e public/favicon.svg.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(ROOT, "scripts", "icon-source.png");
const work = mkdtempSync(join(tmpdir(), "controle-icone-"));
try {
  // O `tauri icon` gera todos os tamanhos (o .ico leva 16, 24, 32, 48, 64 e 256 px).
  execFileSync(
    process.execPath,
    [join(ROOT, "node_modules", "@tauri-apps", "cli", "tauri.js"), "icon", source, "-o", work],
    { stdio: "ignore" },
  );
  const icons = join(ROOT, "src-tauri", "icons");
  for (const name of ["icon.ico", "icon.png", "32x32.png", "128x128.png", "128x128@2x.png"])
    copyFileSync(join(work, name), join(icons, name));
  copyFileSync(join(work, "icon.ico"), join(ROOT, "scripts", "icon.ico"));
  copyFileSync(join(ROOT, "scripts", "icon.svg"), join(ROOT, "public", "favicon.svg"));
  console.log("Gerados src-tauri/icons, scripts/icon.ico e public/favicon.svg");
} finally {
  rmSync(work, { recursive: true, force: true });
}
