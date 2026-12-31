/**
 * O aviso fica numa faixa própria, na parte de baixo da janela: a página rola por trás da faixa, e
 * não por trás do aviso. Estas contas dizem quanto reservar e o que não pode sumir atrás dela.
 */

/** Folga entre o conteúdo e a faixa: o anel de foco do último botão fica inteiro à vista. */
const FOCUS_ROOM = 8;

/** Altura a reservar: a da região que tem aviso, mais a folga. Vazia ou fora da tela, a região mede zero. */
export const toastSpace = (heights: readonly number[]): number => {
  const band = Math.max(0, ...heights.map(height => (Number.isFinite(height) ? Math.ceil(height) : 0)));
  return band > 0 ? band + FOCUS_ROOM : 0;
};

/** A página está rolada até o fim? Com zoom a rolagem tem fração: a sobra menor que 2 px conta como fim. */
export const atPageEnd = (page: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean =>
  page.scrollHeight - page.clientHeight - page.scrollTop < 2;

/**
 * O campo ou botão com foco ficou, inteiro ou em parte, atrás da faixa? Só vale para o que estava à
 * vista e cabe na parte livre da janela: a tela inteira com foco (ao trocar de área) não é rolada.
 */
export const behindToastBand = (
  box: { top: number; bottom: number },
  viewportHeight: number,
  space: number,
): boolean => {
  const free = viewportHeight - space;
  return space > 0 && box.bottom > free && box.top < viewportHeight && box.bottom - box.top <= free;
};
