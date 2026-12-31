// Copia o Precificador (precificador/src) para public/precificador, de onde o app abre a página.
// Roda antes de `npm run dev` e `npm run build`.
import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../precificador/src", import.meta.url));
const target = fileURLToPath(new URL("../public/precificador", import.meta.url));

rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
