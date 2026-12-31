import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GENERAL } from "../domain/marketplace";
import { ratio } from "../domain/ratio";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { missingQuestion, MonthlyReportButton } from "./MonthlyReportButton";

const tiktok = { id: "b", name: "TikTok Shop", side: "missing" as const, share: ratio(1, 4) };
const shein = { id: "c", name: "Shein", side: "missing" as const, share: ratio(1, 20) };

describe("pergunta antes de gerar o PDF do mês", () => {
  it("diz qual canal falta, quanto ele pesou e o efeito no PDF", () => {
    expect(missingQuestion([tiktok], TODAY)).toEqual({
      title: "Falta lançar TikTok Shop",
      description:
        "TikTok Shop vendeu em novembro (25,0% do faturamento) e está sem lançamento em dezembro. As variações do PDF vão incluir essa falta.",
    });
    expect(missingQuestion([tiktok, shein], TODAY)).toEqual({
      title: "Falta lançar TikTok Shop e Shein",
      description:
        "TikTok Shop e Shein venderam em novembro (30,0% do faturamento) e estão sem lançamento em dezembro. As variações do PDF vão incluir essa falta.",
    });
  });

  it("deixa a janela da pergunta pronta só quando falta um canal", () => {
    const base = sampleBase();
    const html = (clientId: string) =>
      renderToStaticMarkup(
        createElement(MonthlyReportButton, {
          base,
          clientId,
          scope: GENERAL,
          period: TODAY,
          today: TODAY,
          saved: true,
          dirty: false,
          onNotice: () => {},
        }),
      );
    expect(html("alfa")).not.toContain("<dialog");
    expect(html("beta")).toContain("<dialog");
  });
});
