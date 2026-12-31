import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { ClientSelect } from "./ClientSelect";
import { StoreConsolidated } from "./StoreConsolidated";

const base = sampleBase();
const nothing = () => {};
const select = (value: string | null, clients = base.clients) =>
  renderToStaticMarkup(createElement(ClientSelect, { clients, value, onClient: nothing, onAll: nothing }));

describe("seletor de cliente", () => {
  it("oferece Todas as lojas antes dos clientes", () => {
    const options = [...select(base.clients[0]!.id).matchAll(/<option[^>]*>([^<]*)/g)].map(match =>
      match[1]!.replace("&amp;", "&"),
    );
    expect(options).toEqual(["Todas as lojas", ...base.clients.map(client => client.name)]);
    expect(select(base.clients[0]!.id)).toMatch(new RegExp(`selected=""[^>]*>${base.clients[0]!.name}<`));
  });

  it("sem cliente não oferece a soma", () => {
    expect(select(null, [])).not.toContain("Todas as lojas");
    expect(select(null, [])).toContain("Nenhum cliente");
  });

  it("no consolidado diz que escolher um cliente abre o mensal dele", () => {
    const html = renderToStaticMarkup(
      createElement(StoreConsolidated, {
        base,
        initialPeriod: TODAY,
        today: TODAY,
        onClose: nothing,
        onClient: nothing,
      }),
    );
    expect(html).toMatch(/<label[^>]*>Abrir cliente no mensal<\/label>.*selected="">Abrir cliente no mensal</s);
  });
});
