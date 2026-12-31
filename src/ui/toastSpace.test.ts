import { expect, it } from "vitest";
import { atPageEnd, behindToastBand, toastSpace } from "./toastSpace";

it("reserva a altura da faixa que tem aviso, com folga para o anel de foco, e nada sem aviso à vista", () => {
  expect(toastSpace([0, 110])).toBe(118);
  expect(toastSpace([129.2, 0])).toBe(138); // texto em três linhas, com zoom: arredonda para cima
  expect(toastSpace([0, 0])).toBe(0); // sem aviso, ou com a área de Vendas e Ads escondida
  expect(toastSpace([])).toBe(0);
  expect(toastSpace([Number.NaN, 98])).toBe(106);
});

it("reconhece a página no fim, mesmo com a fração de rolagem do zoom", () => {
  expect(atPageEnd({ scrollTop: 533, scrollHeight: 1353, clientHeight: 820 })).toBe(true);
  expect(atPageEnd({ scrollTop: 531.6, scrollHeight: 1353, clientHeight: 820 })).toBe(true);
  expect(atPageEnd({ scrollTop: 0, scrollHeight: 820, clientHeight: 820 })).toBe(true); // página que não rola
  expect(atPageEnd({ scrollTop: 400, scrollHeight: 1353, clientHeight: 820 })).toBe(false);
  expect(atPageEnd({ scrollTop: 531, scrollHeight: 1353, clientHeight: 820 })).toBe(false);
});

it("só traz de volta o campo com foco que ficou atrás da faixa e cabe na parte livre", () => {
  const janela = 820,
    faixa = 110; // parte livre: de 0 a 710
  expect(behindToastBand({ top: 730, bottom: 774 }, janela, faixa)).toBe(true); // inteiro atrás da faixa
  expect(behindToastBand({ top: 690, bottom: 734 }, janela, faixa)).toBe(true); // metade atrás
  expect(behindToastBand({ top: 600, bottom: 644 }, janela, faixa)).toBe(false); // à vista
  expect(behindToastBand({ top: 666, bottom: 710 }, janela, faixa)).toBe(false); // encostado na faixa
  expect(behindToastBand({ top: 900, bottom: 944 }, janela, faixa)).toBe(false); // abaixo da janela: não estava à vista
  expect(behindToastBand({ top: 60, bottom: 2400 }, janela, faixa)).toBe(false); // a tela inteira com foco não é rolada
  expect(behindToastBand({ top: 730, bottom: 774 }, janela, 0)).toBe(false); // sem faixa
});
