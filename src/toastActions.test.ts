import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BudgetPlanner } from "./components/BudgetPlanner";
import { HistoryTable } from "./components/HistoryTable";
import { MetricsPanel } from "./components/MetricsPanel";
import { ProfitLine } from "./components/ProfitLine";
import { QuickEntry } from "./components/QuickEntry";
import { StoreConsolidated } from "./components/StoreConsolidated";
import { WeeklyScreen } from "./components/WeeklyScreen";
import { buildMonthView } from "./domain/metrics";
import { sampleBase, TODAY } from "./testing/sampleBase";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: () => Promise.reject(new Error("sem Tauri")) }));

/** Nenhum aviso é um beco sem saída: quem diz o que falta traz o botão que leva até lá. */
const nothing = () => {};
const base = sampleBase();
const bare = {
  ...base,
  marketplaces: base.marketplaces.filter(market => market.kind === "legacy"),
  records: [],
  dailyRecords: [],
  limits: {},
};
const html = <P extends object>(component: ComponentType<P>, props: P) =>
  renderToStaticMarkup(createElement(component, props));
const button = (label: string) => new RegExp(`<button[^>]*>${label}</button>`);

describe("avisos levam direto à ação", () => {
  const profit = (pricing: readonly { id: string; name: string; samples: [] }[], month = 12) =>
    html(ProfitLine, {
      base,
      clientId: "alfa",
      clientName: "Loja Alfa",
      period: { year: 2026, month },
      pricing,
      linkedId: undefined,
      onPrices: nothing,
      onLink: nothing,
    });

  it("lucro estimado: cadastra os preços ou vincula a planilha, conforme o que falta", () => {
    const unpriced = profit([{ id: "cva:alfa", name: "Loja Alfa", samples: [] }]);
    expect(unpriced).toMatch(button("Cadastrar preços"));
    expect(unpriced).toContain("sem preços para as vendas do mês");
    expect(unpriced).not.toContain("<details");
    expect(profit([{ id: "outro", name: "Outro", samples: [] }])).toMatch(button("Vincular preços"));
  });

  it("lucro estimado de um mês sem vendas não pede preço", () => {
    const noSales = html(ProfitLine, {
      base: bare,
      clientId: "alfa",
      clientName: "Loja Alfa",
      period: TODAY,
      pricing: [{ id: "cva:alfa", name: "Loja Alfa", samples: [] }],
      onPrices: nothing,
      onLink: nothing,
    });
    expect(noSales).toContain("aparece depois de lançar as vendas do mês");
    expect(noSales).not.toContain("<button");
  });

  it("teto de Ads: define aqui ou vai ao padrão da Visão geral", () => {
    const market = html(BudgetPlanner, {
      base: { ...base, limits: {} },
      clientId: "alfa",
      marketId: "alfa-1",
      period: TODAY,
      today: TODAY,
      onLimit: () => true,
      onOpenGeneral: nothing,
    });
    expect(market).toContain("Nenhum teto definido neste mês.");
    expect(market).toMatch(button("Definir teto"));
    expect(market).toMatch(button("Definir padrão na Visão geral"));
    const general = html(BudgetPlanner, {
      base: { ...base, limits: {} },
      clientId: "alfa",
      marketId: "general",
      period: TODAY,
      today: TODAY,
      onLimit: () => true,
    });
    expect(general).toMatch(button("Definir teto"));
    expect(general).not.toContain("na Visão geral</button>");
  });

  it("mês e histórico vazios levam ao lançamento", () => {
    const view = buildMonthView([], TODAY, TODAY);
    expect(
      html(MetricsPanel, {
        view,
        projection: null,
        today: TODAY,
        status: "current",
        previousStatus: "past",
        onFill: nothing,
      }),
    ).toMatch(button("Lançar este mês"));
    expect(
      html(HistoryTable as ComponentType<object>, {
        records: [],
        today: TODAY,
        selected: TODAY,
        onOpen: nothing,
        onDelete: nothing,
        onFill: nothing,
      }),
    ).toMatch(button("Lançar este mês"));
  });

  it("totais desatualizados levam à atualização", () => {
    const rows = [{ year: 2026, month: 12, pairsSold: 10, revenueCents: 100_000, adsSpendCents: 5_000, throughDay: 5 }];
    expect(
      html(MetricsPanel, {
        view: buildMonthView(rows, TODAY, TODAY),
        projection: null,
        today: TODAY,
        status: "current",
        previousStatus: "past",
        onFill: nothing,
      }),
    ).toMatch(button("Atualizar totais"));
  });

  it("cliente sem marketplace: cadastra na hora, no lançamento rápido e no semanal", () => {
    expect(
      html(QuickEntry, {
        base: bare,
        clientId: "alfa",
        period: TODAY,
        today: TODAY,
        justSaved: false,
        onDirty: nothing,
        onNavigate: nothing,
        onSave: nothing,
        onClose: nothing,
        onAddMarket: nothing,
        onOpenMonth: nothing,
      }),
    ).toMatch(button("Cadastrar marketplace"));
    expect(
      html(WeeklyScreen, {
        base: bare,
        initialClientId: "alfa",
        today: TODAY,
        onClose: nothing,
        onDirty: nothing,
        onSave: nothing as never,
        onDelete: nothing as never,
        onAddMarket: nothing,
      }),
    ).toMatch(button("Cadastrar marketplace"));
  });

  it("consolidado sem loja leva ao cadastro; sem lançamento, ao mês", () => {
    const store = (at: typeof base) =>
      html(StoreConsolidated, {
        base: at,
        initialPeriod: { year: 2026, month: 12 },
        today: TODAY,
        onClose: nothing,
        onClient: nothing,
        onWeekly: nothing,
      });
    expect(store(bare)).toMatch(button("Cadastrar loja"));
    expect(store({ ...base, records: [] })).toMatch(button("Abrir lançamentos"));
  });
});
