// Atalho definitivo: servidor oculto e perfil fixo, preservando os dados entre aberturas.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const quote = text => `'${text.replace(/'/g, "''")}'`;
const command = `Start-Process -FilePath ${quote(process.execPath)} -ArgumentList ${quote(`"${join(ROOT, "scripts", "abrir-controle.mjs")}"`)} -WorkingDirectory ${quote(ROOT)} -WindowStyle Hidden`;
const encoded = Buffer.from(command, "utf16le").toString("base64");
const powershell = join(
  process.env.SystemRoot ?? "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);
const script = `
$desktop = [Environment]::GetFolderPath('Desktop')
$path = Join-Path $desktop 'Controle de Vendas e Ads.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($path)
$shortcut.TargetPath = ${quote(powershell)}
$shortcut.Arguments = ${quote(`-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${encoded}`)}
$shortcut.WorkingDirectory = ${quote(ROOT)}
$shortcut.WindowStyle = 7
$shortcut.IconLocation = ${quote(`${join(ROOT, "scripts", "icon.ico")},0`)}
$shortcut.Description = 'Controle de Vendas e Ads: clientes, marketplaces e limite de Ads por par'
$shortcut.Save()
Write-Output $path
`;
console.log(
  execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" }).trim(),
);
