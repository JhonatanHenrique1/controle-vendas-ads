import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { HomeScreen } from "./HomeScreen";

const nothing = () => {};

it("o seletor de mês tem campo próprio, com o rótulo em cima, separado do botão Cadastro de clientes", () => {
  const html = renderToStaticMarkup(
    createElement(HomeScreen, {
      base: sampleBase(),
      period: TODAY,
      today: TODAY,
      onPeriodChange: nothing,
      onOpen: nothing,
      onQuickEntry: nothing,
      onSummary: nothing,
      onGoal: () => true,
    }),
  );
  expect(html).toMatch(
    /<div class="home-period"><button type="button" class="btn-secondary btn-compact">Cadastro de clientes<\/button><div class="field"><label class="field-label" for="inicio-periodo">Mês\/Ano<\/label><select id="inicio-periodo"/,
  );
});
