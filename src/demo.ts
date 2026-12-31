import "./styles/demo.css";
import salesExample from "../docs/exemplo/vendas.json";
import pricingExample from "../docs/exemplo/precificador.json";
import { STORAGE_KEY } from "./storage/base";
import { parseWorkspace } from "./storage/workspaceFormat";
import { PRICING_KEY } from "./ui/pricingSamples";

/** Os exemplos terminam em dezembro de 2026: a demonstração sempre abre nesse dia. */
export const DEMO_START = new Date(2026, 11, 31, 9);
const SOURCE_URL = "https://github.com/JhonatanHenrique1/controle-vendas-ads";
const OWN_KEY = /^(controle|precificador)[-.]/;

export function fixClock(start: Date): void {
  const RealDate = Date;
  const offset = start.getTime() - RealDate.now();
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args) =>
      args.length === 0 ? new target(target.now() + offset) : Reflect.construct(target, args),
    get: (target, key) => (key === "now" ? () => target.now() + offset : Reflect.get(target, key)),
  });
}

/** Só preenche o que está vazio: recarregar a página mantém o que a pessoa mudou. */
export function fillExamples(storage: Pick<Storage, "getItem" | "setItem">): void {
  if (storage.getItem(STORAGE_KEY) === null) {
    const sales = parseWorkspace(JSON.stringify(salesExample));
    if (!sales.ok) throw new Error(sales.reason);
    storage.setItem(STORAGE_KEY, JSON.stringify(sales.base));
  }
  if (storage.getItem(PRICING_KEY) === null) storage.setItem(PRICING_KEY, JSON.stringify(pricingExample.dados));
}

function restart(): void {
  for (const key of Object.keys(localStorage)) if (OWN_KEY.test(key)) localStorage.removeItem(key);
  location.reload();
}

function showNotice(): void {
  const notice = document.createElement("aside");
  notice.className = "demo-notice";
  notice.setAttribute("aria-label", "Sobre esta demonstração");
  const text = document.createElement("p");
  text.textContent = "Demonstração com lojas e valores inventados. O que você mudar fica só neste navegador.";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Recomeçar";
  button.addEventListener("click", restart);
  const link = document.createElement("a");
  link.href = SOURCE_URL;
  link.textContent = "Ver o código";
  notice.append(text, button, link);
  document.body.prepend(notice);
}

export function startDemo(): void {
  fixClock(DEMO_START);
  fillExamples(localStorage);
  showNotice();
}
