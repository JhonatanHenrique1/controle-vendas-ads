import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { compareMarketplaces, ComparisonColumn } from "../domain/marketplaceComparison";
import { MarketplaceComparison } from "./MarketplaceComparison";

const column = (revenue: bigint): ComparisonColumn => ({
  revenue,
  pairs: 1n,
  ads: 0n,
  share: null,
  ticket: null,
  adsShare: null,
  returnOnAds: null,
});
const render = (groups: ReturnType<typeof compareMarketplaces>["groups"]) =>
  renderToStaticMarkup(createElement(MarketplaceComparison, { comparison: { total: column(300n), groups } }));

it("a coluna que soma modalidades diz que é uma soma e de quantos canais", () => {
  const html = render([
    { id: "shopee", name: "Shopee", ...column(100n), variants: [{ id: "shopee", name: "Shopee", ...column(100n) }] },
    {
      id: "tiktok",
      name: "TikTok",
      ...column(200n),
      variants: [
        { id: "tiktok live", name: "TikTok Live", ...column(50n) },
        { id: "tiktok shop", name: "TikTok Shop", ...column(150n) },
      ],
    },
  ]);
  expect(html).toContain('<th scope="col">Shopee</th>');
  expect(html).toMatch(
    /<th scope="col">TikTok<small>Soma de 2 canais<\/small><button[^>]*aria-label="Expandir canais de TikTok"[^>]*>Ver canais<\/button><\/th>/,
  );
});

it("a ajuda do Retorno s/ Ads diz que a conta usa o faturamento total e inclui vendas orgânicas", () => {
  const html = render([
    { id: "shopee", name: "Shopee", ...column(100n), variants: [{ id: "shopee", name: "Shopee", ...column(100n) }] },
  ]);
  expect(html).toContain("Retorno s/ Ads divide o faturamento total pelo gasto em Ads e inclui vendas orgânicas.");
});
