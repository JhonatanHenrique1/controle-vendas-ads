(function (root) {
  "use strict";
  const key = "precificador-rapido.tela.v1";
  function read(storage) {
    try {
      return JSON.parse(storage.getItem(key) || "{}") || {};
    } catch (_) {
      return {};
    }
  }
  const theme = value => (value === "light" ? "light" : "dark");
  const menu = value => (value === "aberto" ? "aberto" : "recolhido");
  function apply(element, options) {
    if (element) {
      element.dataset.theme = theme(options.tema);
      element.dataset.menu = menu(options.menu);
    }
  }
  // Dentro do sistema, o tema é o da barra global; sozinho no navegador, vale a escolha do próprio Precificador.
  function hostTheme(host) {
    try {
      const value = host && typeof host.theme === "function" ? host.theme() : null;
      return value === "light" || value === "dark" ? value : null;
    } catch (_) {
      return null;
    }
  }
  const parentHost = () => {
    try {
      return root.parent !== root ? root.parent.pricingHost || null : null;
    } catch (_) {
      return null;
    }
  };
  root.PricingAppearance = { read, theme, menu, apply, hostTheme };
  try {
    const saved = read(root.localStorage);
    apply(root.document?.documentElement, { ...saved, tema: hostTheme(parentHost()) ?? saved.tema });
  } catch (_) {
    /* Usa o padrão do HTML. */
  }
})(globalThis);
