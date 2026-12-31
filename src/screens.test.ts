import { createElement, createRef, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnnualReportDialog } from "./components/AnnualReportDialog";
import { BudgetPlanner } from "./components/BudgetPlanner";
import { DailyWeekEditor } from "./components/DailyWeekEditor";
import { HomeScreen } from "./components/HomeScreen";
import { MonthForm } from "./components/MonthForm";
import { QuickEntry } from "./components/QuickEntry";
import { SplitMonth } from "./components/SplitMonth";
import { StoreConsolidated } from "./components/StoreConsolidated";
import { WeeklyScreen } from "./components/WeeklyScreen";
import { YearSummary } from "./components/YearSummary";
import { GENERAL, scopedRecords } from "./domain/marketplace";
import { parseWorkspace } from "./storage/workspaceFormat";
import { buildPeriodGroups } from "./ui/periodOptions";
import { STORAGE_KEY } from "./storage/base";
import { sampleBase, TODAY } from "./testing/sampleBase";
import { WorkspaceApp } from "./WorkspaceApp";

/**
 * Rede de segurança da interface: o HTML de cada tela com dados inventados e data fixa.
 * Uma reorganização de código não pode mudar estes arquivos; uma mudança de tela muda só o que
 * foi pedido, e a diferença aparece linha a linha em src/__snapshots__/telas.
 */
const base = sampleBase();
const nothing = () => {};
const saved = () => ({ ok: true as const, base, sourceVersion: 4 });
const html = (screen: ReactElement) => `${renderToStaticMarkup(screen).replace(/></g, ">\n<")}\n`;
const file = (name: string) => `./__snapshots__/screens/${name}.html`;

function openWith(saved: string | null) {
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => (key === STORAGE_KEY ? saved : null),
      setItem: nothing,
      removeItem: nothing,
    },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(TODAY.year, TODAY.month - 1, TODAY.day, 9, 0));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("telas com dados inventados", () => {
  it("a base inventada é aceita pelo sistema", () => {
    expect(parseWorkspace(JSON.stringify(base)).ok).toBe(true);
  });

  it("tela mensal, visão geral", async () => {
    openWith(JSON.stringify(base));
    await expect(html(createElement(WorkspaceApp))).toMatchFileSnapshot(file("mensal-geral"));
  });

  it("início, todos os clientes", async () => {
    await expect(
      html(
        createElement(HomeScreen, {
          base,
          period: TODAY,
          today: TODAY,
          onPeriodChange: nothing,
          onOpen: nothing,
          onQuickEntry: nothing,
          onSummary: nothing,
          onGoal: () => true,
        }),
      ),
    ).toMatchFileSnapshot(file("inicio"));
  });

  it("lançamento rápido", async () => {
    await expect(
      html(
        createElement(QuickEntry, {
          base,
          clientId: "beta",
          period: { year: 2026, month: 12 },
          today: TODAY,
          justSaved: false,
          onDirty: nothing,
          onNavigate: nothing,
          onSave: nothing,
          onClose: nothing,
        }),
      ),
    ).toMatchFileSnapshot(file("lancamento-rapido"));
  });

  it("primeira abertura, sem cliente", async () => {
    openWith(null);
    await expect(html(createElement(WorkspaceApp))).toMatchFileSnapshot(file("mensal-sem-cliente"));
  });

  it("base ilegível", async () => {
    openWith("{quebrado");
    await expect(html(createElement(WorkspaceApp))).toMatchFileSnapshot(file("mensal-base-ilegivel"));
  });

  it("formulário de um marketplace", async () => {
    const ref = createRef<HTMLInputElement>();
    await expect(
      html(
        createElement(MonthForm, {
          selected: TODAY,
          periodGroups: buildPeriodGroups(scopedRecords(base, "alfa", "alfa-0"), TODAY, TODAY),
          draft: { pairs: "120", revenue: "8.000,00", ads: "abc" },
          errors: { ads: "Informe um valor válido." },
          isExisting: true,
          hint: "Dica do mês.",
          dirty: true,
          inputRefs: { pairs: ref, revenue: ref, ads: ref },
          onPeriodChange: nothing,
          onEdit: nothing,
          onBlur: nothing,
          onSubmit: nothing,
          onNewMonth: nothing,
          cutoff: { value: 11, max: 13, month: 12, saved: "Salvo com totais até 11/12." },
          onCutoffChange: nothing,
        }),
      ),
    ).toMatchFileSnapshot(file("formulario-do-mes"));
  });

  it("limite de Ads de um marketplace com teto próprio", async () => {
    await expect(
      html(
        createElement(BudgetPlanner, {
          base,
          clientId: "alfa",
          marketId: "alfa-1",
          period: TODAY,
          today: TODAY,
          onLimit: () => true,
        }),
      ),
    ).toMatchFileSnapshot(file("limite-de-ads"));
  });

  it("distribuição de um mês não separado", async () => {
    await expect(
      html(
        createElement(SplitMonth, {
          markets: base.marketplaces.filter(m => m.clientId === "beta"),
          source: base.records.filter(r => r.marketplaceId === "legacy:beta"),
          clientId: "beta",
          period: { year: 2024, month: 12 },
          onSave: () => true,
          onCancel: nothing,
        }),
      ),
    ).toMatchFileSnapshot(file("detalhar-mes"));
  });

  it("resumo do ano", async () => {
    await expect(
      html(
        createElement(YearSummary, {
          base,
          clientId: "alfa",
          clientName: "Loja Alfa",
          initialScope: GENERAL,
          initialPeriod: TODAY,
          today: TODAY,
          onReport: nothing,
          onClose: nothing,
        }),
      ),
    ).toMatchFileSnapshot(file("resumo-do-ano"));
  });

  it("escolhas do relatório anual", async () => {
    await expect(
      html(
        createElement(AnnualReportDialog, {
          base,
          clientId: "alfa",
          clientName: "Loja Alfa",
          initialScope: GENERAL,
          initialYear: 2026,
          today: TODAY,
          dirty: false,
          onClose: nothing,
        }),
      ),
    ).toMatchFileSnapshot(file("relatorio-anual"));
  });

  it("consolidado de lojas", async () => {
    await expect(
      html(
        createElement(StoreConsolidated, {
          base,
          initialPeriod: TODAY,
          today: TODAY,
          onClose: nothing,
          onClient: nothing,
        }),
      ),
    ).toMatchFileSnapshot(file("consolidado"));
  });

  it("controle semanal", async () => {
    await expect(
      html(
        createElement(WeeklyScreen, {
          base,
          initialClientId: "alfa",
          today: TODAY,
          onClose: nothing,
          onDirty: nothing,
          onSave: saved,
          onDelete: async () => saved(),
        }),
      ),
    ).toMatchFileSnapshot(file("semanal"));
  });

  it("lançamento diário de um marketplace", async () => {
    await expect(
      html(
        createElement(DailyWeekEditor, {
          start: "2026-12-07",
          clientId: "alfa",
          marketplaceId: "alfa-0",
          marketplaceName: "Shopee",
          source: base.dailyRecords.filter(r => r.marketplaceId === "alfa-0" && r.date < "2026-12-14"),
          onDirty: nothing,
          onSave: saved,
          onDelete: async () => saved(),
        }),
      ),
    ).toMatchFileSnapshot(file("semanal-lancamento"));
  });
});
