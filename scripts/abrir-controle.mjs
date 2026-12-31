// Abre o Controle de Vendas & Ads com um clique (usado pelo atalho da Área de Trabalho).
// 1. Se o controle já estiver no ar em 127.0.0.1:5186, recompila se o código mudou e abre a janela.
// 2. Senão, recompila se o código mudou, inicia o servidor local e abre a janela.
// O atalho roda este script oculto: o servidor fica no ar até o Windows encerrar a sessão
// (ou até finalizar o processo "node" no Gerenciador de Tarefas).
// CONTROLE_SEM_NAVEGADOR=1 inicia o servidor sem abrir janela (usado nos testes).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP_URL = "http://127.0.0.1:5186/";
const TITLE = "Controle de Vendas & Ads";

process.title = `${TITLE} (servidor local)`;
process.chdir(ROOT);

function showError(message) {
  console.error(`\n${message}\n`);
  const text = message.replace(/'/g, "''");
  spawnSync("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    `Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show('${text}', '${TITLE}', 'OK', 'Error')`,
  ]);
  process.exit(1);
}

/** Confere se quem responde na porta é este controle, e não outro programa. */
async function isRunning() {
  try {
    const response = await fetch(APP_URL, { signal: AbortSignal.timeout(1500) });
    return response.ok && (await response.text()).includes("Controle de Vendas");
  } catch {
    return false;
  }
}

function newestChange(path) {
  const info = statSync(path);
  if (!info.isDirectory()) return info.mtimeMs;
  return readdirSync(path).reduce((latest, name) => Math.max(latest, newestChange(join(path, name))), info.mtimeMs);
}

function buildIsStale() {
  const built = join(ROOT, "dist", "index.html");
  if (!existsSync(built)) return true;
  const builtAt = statSync(built).mtimeMs;
  return ["src", "public", "index.html", "vite.config.ts", "package.json"]
    .map(name => join(ROOT, name))
    .some(path => existsSync(path) && newestChange(path) > builtAt);
}

function findBrowser() {
  const programFiles = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA];
  const candidates = [
    ...programFiles.map(base => base && join(base, "Google", "Chrome", "Application", "chrome.exe")),
    ...programFiles.map(base => base && join(base, "Microsoft", "Edge", "Application", "msedge.exe")),
  ];
  return candidates.find(path => path && existsSync(path)) ?? null;
}

// Perfil próprio e fixo do navegador. Sem ele, o Chrome abre no último perfil usado, e cada
// perfil tem um localStorage diferente: os dados pareciam "sumir" ao trocar de perfil.
const BROWSER_PROFILE = join(process.env.LOCALAPPDATA ?? ROOT, "ControleVendasAds", "navegador");

/** Janela própria (modo aplicativo) no Chrome; sem Chrome, Edge; sem os dois, o navegador padrão. */
function openWindow() {
  if (process.env.CONTROLE_SEM_NAVEGADOR === "1") return;
  const browser = findBrowser();
  const child = browser
    ? spawn(
        browser,
        [`--user-data-dir=${BROWSER_PROFILE}`, "--no-first-run", "--no-default-browser-check", `--app=${APP_URL}`],
        { detached: true, stdio: "ignore" },
      )
    : spawn("cmd.exe", ["/c", "start", "", APP_URL], { detached: true, stdio: "ignore" });
  child.unref();
}

if (await isRunning()) {
  // O servidor já no ar entrega o dist do disco a cada pedido: basta recompilar se o código mudou.
  if (buildIsStale()) {
    try {
      const { build } = await import("vite");
      await build({ logLevel: "warn" });
    } catch (error) {
      showError(`Não foi possível atualizar o controle.
${error?.message ?? error}`);
    }
  }
  openWindow();
  process.exit(0);
}

let vite;
try {
  vite = await import("vite");
} catch {
  showError(`As dependências não estão instaladas.\nAbra um terminal em\n${ROOT}\ne rode: npm install`);
}

try {
  if (buildIsStale()) {
    console.log("Preparando a versão atualizada do controle...");
    await vite.build({ logLevel: "warn" });
  }
  await vite.preview({ logLevel: "warn" });
} catch (error) {
  const busy = /port .*in use/i.test(String(error?.message));
  showError(
    busy
      ? "A porta 5186 está ocupada por outro programa.\nFeche-o e tente de novo."
      : `Não foi possível abrir o controle.\n${error?.message ?? error}`,
  );
}

console.log(`${TITLE} aberto em ${APP_URL}`);
console.log("Deixe esta janela aberta (pode ficar minimizada). Para encerrar, feche-a.");
openWindow();
