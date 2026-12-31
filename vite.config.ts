import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Host e porta fixos de propósito: o localStorage é separado por origem
// (protocolo + host + porta). Abrir em outro endereço mostra uma base vazia.
const address = { host: "127.0.0.1", port: 5186, strictPort: true };

// Servidor do atalho (vite preview): mesma política do programa instalado, sem rede externa,
// sem scripts embutidos e quadro só do próprio app (o Precificador abre dentro dele).
const securityHeaders = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

export default defineConfig(({ mode }) => ({
  // A demonstração fica em uma subpasta do site.
  base: mode === "demo" ? "./" : "/",
  plugins: [react()],
  server: address,
  preview: { ...address, headers: securityHeaders },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // O React de desenvolvimento guarda a origem de cada elemento e, em rajadas, uma tela grande leva segundos.
    testTimeout: 20_000,
    // Sem isto o Vitest entrega CSS vazio; o teste de contraste lê as cores de verdade.
    css: { include: [/(tokens|app)\.css/] },
  },
}));
