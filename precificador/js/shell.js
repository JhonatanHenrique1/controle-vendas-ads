(function () {
  "use strict";
  const P = globalThis.Pricing,
    repository = globalThis.PricingStorage,
    rules = globalThis.PricingRules,
    sheet = globalThis.PricingWorksheet;
  const $ = id => document.getElementById(id);
  const esc = value =>
    String(value ?? "").replace(
      /[&<>"']/g,
      char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
    );
  const { draftKeys, norm, describe, readBackup, sameName, mergeStores, describeMerge, mergeDrafts } =
    globalThis.PricingImport;
  const areas = ["excel", "clientes", "backup"];
  const titles = { excel: "Precificação e margem", clientes: "Clientes", backup: "Backup e dados" };
  // Sem nada salvo, a tela pergunta antes de criar qualquer coisa (offerStart).
  let store = repository.load({ create: false }),
    persisted = store,
    area = "excel",
    busy = false,
    paused = !repository.writable;
  let modalResolve = null,
    modalFocus = null,
    undo = null;
  const owner = () => store.clients.find(client => client.id === store.activeClientId);
  const readOnly = () => paused || busy || needsStart() || !repository.writable;
  const stamp = value =>
    value && Number.isFinite(Date.parse(value))
      ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
      : "Ainda não registrado";
  // Dentro do Controle de Vendas e Ads (quadro do mesmo app): os arquivos vão para a pasta de backups
  // do app e ele fica sabendo de alterações que não puderam ser guardadas. Aberto sozinho, nada muda.
  const host = (() => {
    try {
      return window.parent !== window ? window.parent.pricingHost || null : null;
    } catch (_) {
      return null;
    }
  })();
  const native = Boolean(host?.saveFile);
  let catalog = [],
    checkingRecovery = false;
  const shared = id => catalog.find(client => client.pricingId === id);
  const needsStart = () => repository.empty && (checkingRecovery || !catalog.length);
  function projectCatalog() {
    if (!host?.catalog || !repository.writable) return;
    try {
      const current = host.catalog();
      if (current === null) return;
      catalog = current;
      const clients = (repository.empty ? [] : persisted.clients).map(client => {
        const entry = shared(client.id);
        return entry ? { ...client, name: entry.name } : client;
      });
      for (const entry of catalog) {
        if (!clients.some(client => client.id === entry.pricingId))
          clients.push({ id: entry.pricingId, name: entry.name, live: [], marketplace: [] });
      }
      if (!clients.length) {
        store = persisted;
        return;
      }
      const active = clients.some(client => client.id === store.activeClientId) ? store.activeClientId : clients[0].id;
      store = { ...persisted, clients, activeClientId: active };
    } catch (_) {
      /* A base local permanece disponível. */
    }
  }

  const FOLDER = "Documentos\\Controle de Vendas e Ads\\Precificador";
  const reason = error => error?.message || String(error);

  function notify(message, tone = "success") {
    const node = document.createElement("div");
    node.className = "notice " + (tone === "error" ? "notice-error" : "");
    node.setAttribute("role", tone === "error" ? "alert" : "status");
    const text = document.createElement("span");
    text.textContent = message;
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Fechar";
    close.addEventListener("click", () => node.remove());
    node.append(text, close);
    $("notifications").append(node);
    while ($("notifications").children.length > 3) $("notifications").firstElementChild.remove();
    if (tone !== "error") setTimeout(() => node.remove(), 12000); // erro fica até ser fechado
  }
  function ask({
    title,
    description,
    confirm = "Confirmar",
    cancel = "Cancelar",
    danger = false,
    input = null,
    label = "Nome",
    validate,
  }) {
    if (modalResolve) return Promise.resolve(false);
    modalFocus = document.activeElement;
    $("modal-title").textContent = title;
    $("modal-description").textContent = description;
    $("modal-input-field").hidden = input === null;
    $("modal-label").textContent = label;
    $("modal-input").value = input ?? "";
    $("modal-input").removeAttribute("aria-invalid");
    $("modal-error").hidden = true;
    $("modal-confirm").textContent = confirm;
    $("modal-confirm").classList.toggle("danger", danger);
    $("modal-cancel").textContent = cancel;
    $("modal-form").onsubmit = event => {
      event.preventDefault();
      const value = input === null ? true : $("modal-input").value.trim();
      const error = validate?.(value);
      if (error) {
        $("modal-error").textContent = error;
        $("modal-error").hidden = false;
        $("modal-input").setAttribute("aria-invalid", "true");
        $("modal-input").focus();
        return;
      }
      finishModal(value);
    };
    $("modal").showModal();
    (input !== null ? $("modal-input") : danger ? $("modal-cancel") : $("modal-confirm")).focus();
    if (input !== null) $("modal-input").select();
    return new Promise(resolve => {
      modalResolve = resolve;
    });
  }
  function finishModal(value) {
    const resolve = modalResolve;
    modalResolve = null;
    $("modal").close();
    if (modalFocus?.isConnected) modalFocus.focus({ preventScroll: true });
    resolve?.(value);
  }
  // host.keepPrevious, antes de excluir, importar ou começar vazio: a próxima gravação do arquivo do
  // dia guarda à parte o que estava nele. O pedido é feito antes de gravar, para valer se o app fechar.
  function commit(change) {
    if (readOnly()) {
      notify("A gravação está pausada. Reabra o aplicativo para continuar.", "error");
      return false;
    }
    const next = P.clone(store);
    try {
      change(next);
      repository.save(next);
      persisted = next;
      store = next;
      renderStatus();
      host?.onSave?.();
      return true;
    } catch (error) {
      notify(error.message, "error");
      return false;
    }
  }
  function offerUndo(label, run) {
    undo = run;
    $("undo-last").hidden = false;
    $("undo-last").title = "Desfazer " + label;
    $("undo-detail").textContent = " " + label;
  }
  // A cópia anterior inclui os rascunhos persistidos, antes de qualquer remoção.
  const revision = () =>
    JSON.stringify([
      localStorage.getItem(repository.key),
      localStorage.getItem("precificador-rapido.presets.v1"),
      localDrafts(),
    ]);
  async function preserveBeforeChange() {
    if (readOnly()) return false;
    busy = true;
    try {
      if (sheet.hasUnstoredDrafts()) throw Error("Há rascunhos sem gravação.");
      const before = revision();
      const text = backupText();
      await safetyFile(fileName("seguranca"), text);
      if (paused || !repository.writable || sheet.hasUnstoredDrafts() || revision() !== before)
        throw Error("Os dados mudaram durante a cópia. Confira os valores e tente novamente.");
      return true;
    } catch (error) {
      notify(`A operação foi cancelada: ${reason(error)}. Nada foi alterado.`, "error");
      return false;
    } finally {
      busy = false;
    }
  }
  async function runUndo() {
    if (!sheet.canSwitch()) return;
    if (!undo || readOnly()) return;
    const pendingUndo = undo;
    if (!(await preserveBeforeChange()) || pendingUndo !== undo) return;
    host?.keepPrevious?.();
    if (undo() !== false) {
      undo = null;
      $("undo-last").hidden = true;
    }
  }
  function presetsOf(mode) {
    return repository.effectivePresets(mode, repository.readPresets(), owner().rateOverrides);
  }
  function renderStatus() {
    const client = owner();
    $("sidebar-client").replaceChildren(...store.clients.map(item => new Option(item.name, item.id)));
    $("sidebar-client").value = client.id;
    $("active-name").textContent = client.name;
    const total = sheet.pendingSummary().count;
    $("pending-status").textContent = total ? `Alterações pendentes (${total})` : "Tudo salvo";
    const meta = repository.readMeta();
    $("save-status").textContent = "Última alteração salva em " + stamp(repository.lastChange || meta.lastChangeAt);
    $("data-summary").textContent = `${describe(store)} neste computador.`;
    $("backup-status").textContent = meta.lastBackupAt
      ? `Último backup ${native ? "salvo" : "solicitado"} em ${stamp(meta.lastBackupAt)}${meta.backupFingerprint === repository.contentFingerprint ? " · em dia" : " · há alterações depois dele"}`
      : "Exporte um backup para guardar uma cópia dos seus dados.";
    $("new-client").disabled = readOnly();
    $("import-backup").disabled = $("export-backup").disabled = busy;
    $("import-mode").disabled = repository.damaged;
    if (repository.damaged) $("import-mode").value = "replace";
    $("storage-warning").hidden = !paused;
    if (paused)
      $("storage-warning").textContent =
        repository.warning ||
        "Os dados mudaram em outra janela. Reabra o Precificador para carregar a versão mais recente.";
  }
  // Escolhas de exibição desta tela, fora dos dados e do backup.
  const VIEW_KEY = "precificador-rapido.tela.v1";
  function viewChoice(name) {
    try {
      return JSON.parse(localStorage.getItem(VIEW_KEY))?.[name];
    } catch (_) {
      return undefined;
    }
  }
  function setViewChoice(name, value) {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(VIEW_KEY)) || {};
    } catch (_) {}
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ ...saved, [name]: value }));
    } catch (_) {
      /* vale só até fechar */
    }
  }
  function paintMenu(collapsed) {
    document.documentElement.dataset.menu = collapsed ? "recolhido" : "aberto";
    $("menu-toggle").textContent = collapsed ? "Abrir menu" : "Recolher menu";
    $("menu-toggle").setAttribute("aria-label", collapsed ? "Abrir menu" : "Recolher menu");
    $("menu-toggle").setAttribute("aria-expanded", String(!collapsed));
  }
  function applyDefaults(clients, presetId, values) {
    const target = clients.find(client => client.id === owner().id);
    const overrides = { ...target.rateOverrides };
    if (Object.keys(values).length) overrides[presetId] = { ...values, revisadoEm: new Date().toISOString() };
    else delete overrides[presetId];
    const result = repository.checkClientRates(overrides);
    if (result.problems.length) throw Error(result.problems.join(". "));
    target.rateOverrides = result.clean;
  }
  function context() {
    return {
      viewChoice,
      setViewChoice,
      get client() {
        return owner();
      },
      get clients() {
        return store.clients;
      },
      presetsOf,
      notify,
      ask,
      refreshContext: renderStatus,
      readOnly,
      switchClient,
      copyClient,
      setChannels(ids) {
        const allowed = new Set(rules.CHANNELS.map(item => item.id));
        if (!Array.isArray(ids) || !ids.length || ids.some(id => !allowed.has(id)) || new Set(ids).size !== ids.length)
          return false;
        return commit(next => {
          next.clients.find(item => item.id === owner().id).worksheetChannels = [...ids];
        });
      },
      saveDefaults(_mode, presetId, values) {
        return commit(next => applyDefaults(next.clients, presetId, values));
      },
      commitBatch(clients, defaults) {
        return commit(next => {
          if (defaults) applyDefaults(clients, defaults.id, defaults.values);
          next.clients = clients;
        });
      },
      saveRows(entries) {
        const next = rules.prepare(store, owner().id, entries);
        if (!next.ok) {
          notify(next.error, "error");
          return false;
        }
        return commit(target => {
          target.clients = next.store.clients;
        });
      },
      deleteRows,
    };
  }
  function renderClients() {
    const disabled = readOnly() ? " disabled" : "";
    $("clients-body").innerHTML = store.clients
      .map(client => {
        const id = esc(client.id),
          name = esc(client.name);
        return `<tr><th scope="row">${name}${shared(client.id) ? "<small>Cadastro unificado</small>" : client.id === store.activeClientId ? "<small>Cliente atual</small>" : ""}</th>
        <td>${client.live.length}</td><td>${client.marketplace.length}</td>
        <td><div class="client-actions">
          <button type="button" data-client-open="${id}" aria-label="Abrir planilha de ${name}">Abrir planilha</button>
          <button type="button" data-client-copy="${id}" aria-label="Copiar ${name}"${disabled}>Copiar</button>
          <button type="button" data-client-rename="${id}" aria-label="Renomear ${name}"${disabled}>Renomear</button>
          ${!shared(client.id) && host?.adoptClient ? `<button type="button" data-client-incorporate="${id}"${disabled}>Adicionar a Vendas e Ads</button>` : ""}
          ${!shared(client.id) ? `<button type="button" class="danger-text" data-client-delete="${id}" aria-label="Excluir ${name}"${disabled}>Excluir</button>` : ""}
        </div></td></tr>`;
      })
      .join("");
  }
  function render() {
    renderStatus();
    if (needsStart()) return;
    if (area === "excel") sheet.show(context());
    else if (area === "clientes") renderClients();
  }
  function go(name, focus = true) {
    area = areas.includes(name) ? name : "excel";
    if (location.hash !== "#" + area) history.replaceState(null, "", "#" + area);
    document.body.dataset.sheetArea = area;
    document.title = titles[area] + " · Precificador Rápido";
    $("empty-start").hidden = !needsStart();
    $("menu").hidden = needsStart();
    for (const item of areas) $("area-" + item).hidden = needsStart() || item !== area;
    document.querySelectorAll("[data-area]").forEach(link => {
      if (link.dataset.area === area) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    render();
    if (focus) {
      $("titulo-" + area).focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }
  function switchClient(id) {
    if (id !== store.activeClientId && !sheet.canSwitch()) return false;
    if (!store.clients.some(item => item.id === id)) return false;
    if (id !== store.activeClientId && repository.empty) store = { ...store, activeClientId: id };
    else if (
      id !== store.activeClientId &&
      !commit(next => {
        next.activeClientId = id;
      })
    )
      return false;
    render();
    return true;
  }
  const nameError = (name, except) =>
    !name
      ? "Informe o nome do cliente."
      : name.length > 100
        ? "Use até 100 caracteres."
        : store.clients.some(item => item.id !== except && norm(item.name) === norm(name))
          ? "Já existe um cliente com esse nome."
          : null;
  async function createClient() {
    if (!sheet.canSwitch()) return;
    const name = await ask({
      title: "Adicionar cliente",
      description: host?.createClient
        ? "O cliente também ficará disponível em Vendas e Ads."
        : "Crie uma planilha separada para este cliente.",
      input: "",
      label: "Nome do cliente",
      confirm: "Adicionar cliente",
      validate: nameError,
    });
    if (!name) return;
    if (host?.createClient) {
      try {
        const id = host.createClient(name);
        projectCatalog();
        if (store.clients.some(client => client.id === id)) store = { ...store, activeClientId: id };
        go("excel");
        notify("Cliente criado no cadastro unificado.");
      } catch (error) {
        notify(reason(error), "error");
      }
      return;
    }
    const client = { id: P.uid(), name, live: [], marketplace: [] };
    if (
      !commit(next => {
        next.clients.push(client);
        next.activeClientId = client.id;
      })
    )
      return;
    go("excel");
    notify(`Cliente ${name} adicionado.`);
  }
  async function copyClient(id) {
    if (!sheet.canSwitch()) return;
    const source = store.clients.find(item => item.id === id);
    if (!source) return;
    if (sheet.hasPending(id)) {
      notify("Salve ou desfaça as alterações deste cliente antes de copiar.", "error");
      return;
    }
    const name = await ask({
      title: `Copiar ${source.name}`,
      description: `A cópia terá ${source.live.length} precificações Live, ${source.marketplace.length} de Marketplace e os padrões deste cliente.`,
      input: source.name + " — cópia",
      label: "Nome do novo cliente",
      confirm: "Criar cópia",
      validate: value => nameError(value),
    });
    if (!name) return;
    const current = store.clients.find(item => item.id === id);
    if (!current) return;
    const duplicate = rules.duplicateClient(current, name);
    if (
      !commit(next => {
        next.clients.push(duplicate);
        next.activeClientId = duplicate.id;
      })
    )
      return;
    go("excel");
    notify("Cliente copiado.");
  }
  async function renameClient(id) {
    const client = store.clients.find(item => item.id === id);
    if (!client) return;
    const name = await ask({
      title: "Renomear cliente",
      description: "Escolha o nome exibido nas planilhas e nos relatórios.",
      input: client.name,
      label: "Nome do cliente",
      confirm: "Salvar nome",
      validate: value => nameError(value, id),
    });
    if (!name) return;
    const entry = shared(id);
    if (entry && host?.renameClient) {
      try {
        host.renameClient(entry.id, name);
        projectCatalog();
        render();
        notify("Nome atualizado no cadastro unificado.");
      } catch (error) {
        notify(reason(error), "error");
      }
    } else if (
      commit(next => {
        next.clients.find(item => item.id === id).name = name;
      })
    )
      render();
  }
  async function deleteClient(id) {
    if (shared(id)) {
      notify("Gerencie clientes unificados em Vendas e Ads.", "error");
      return;
    }
    if (!sheet.canSwitch()) return;
    const client = store.clients.find(item => item.id === id);
    if (!client) return;
    const fingerprint = JSON.stringify(client),
      position = store.clients.indexOf(client);
    const accepted = await ask({
      title: `Excluir ${client.name}?`,
      description: `${client.live.length} precificações de Live e ${client.marketplace.length} de Marketplace serão retiradas junto com este cliente${sheet.hasPending(id) ? ", incluindo os rascunhos em andamento" : ""}. Você poderá recuperar pelo botão Desfazer.`,
      confirm: "Excluir cliente",
      danger: true,
    });
    if (!accepted) return;
    if (JSON.stringify(store.clients.find(item => item.id === id)) !== fingerprint) {
      notify("O cadastro mudou. Confira os dados antes de excluir.", "error");
      return;
    }
    if (!(await preserveBeforeChange())) return;
    host?.keepPrevious?.();
    const drafts = sheet.detachDrafts(id);
    if (drafts === false) {
      notify("Não foi possível guardar a remoção dos rascunhos. Reabra o aplicativo para conferir.", "error");
      return;
    }
    let placeholder = null;
    if (
      !commit(next => {
        next.clients = next.clients.filter(item => item.id !== id);
        if (!next.clients.length) {
          placeholder = { id: P.uid(), name: "Meu cliente", live: [], marketplace: [] };
          next.clients.push(placeholder);
        }
        if (next.activeClientId === id) next.activeClientId = next.clients[0].id;
      })
    ) {
      sheet.restoreClientDrafts(id, drafts);
      return;
    }
    render();
    let clientRestored = false;
    offerUndo("exclusão do cliente", () => {
      if (!clientRestored && store.clients.some(item => item.id === id)) return false;
      if (
        !clientRestored &&
        !commit(next => {
          if (
            placeholder &&
            !sheet.hasPending(placeholder.id) &&
            JSON.stringify(next.clients.find(item => item.id === placeholder.id)) === JSON.stringify(placeholder)
          )
            next.clients = next.clients.filter(item => item.id !== placeholder.id);
          next.clients.splice(Math.min(position, next.clients.length), 0, P.clone(client));
          next.activeClientId = id;
        })
      )
        return false;
      clientRestored = true;
      if (!sheet.restoreClientDrafts(id, drafts)) {
        render();
        notify(
          "Cliente recuperado. Não foi possível recuperar os rascunhos. Mantenha esta janela aberta e clique em Desfazer para tentar novamente.",
          "error",
        );
        return false;
      }
      render();
      return true;
    });
    notify(`Cliente ${client.name} excluído.`);
  }
  async function deleteRows(requests, restoreDrafts, mode = "live", detach = () => true) {
    if (readOnly()) return false;
    const clientId = owner().id,
      list = owner()[mode],
      removed = [];
    for (const request of requests) {
      const index = list.findIndex(item => item.id === request.id),
        item = list[index];
      if (request.originalHash === null ? Boolean(item) : !item || rules.signature(item) !== request.originalHash) {
        notify("Uma das linhas mudou. Confira os valores antes de excluir.", "error");
        return false;
      }
      if (item) removed.push({ item: P.clone(item), index });
    }
    removed.sort((a, b) => a.index - b.index);
    const ids = new Set(removed.map(entry => entry.item.id));
    if (!requests.length || !(await preserveBeforeChange())) return false;
    if (owner().id !== clientId || !detach()) return false;
    if (removed.length) host?.keepPrevious?.();
    if (
      removed.length &&
      !commit(next => {
        const client = next.clients.find(item => item.id === clientId);
        client[mode] = client[mode].filter(item => !ids.has(item.id));
      })
    )
      return false;
    offerUndo("exclusão de precificações", () => {
      const client = store.clients.find(item => item.id === clientId);
      if (!client || removed.some(entry => client[mode].some(item => item.id === entry.item.id))) {
        notify("Não foi possível restaurar. Confira o cliente e suas precificações.", "error");
        return false;
      }
      if (
        removed.length &&
        !commit(next => {
          const target = next.clients.find(item => item.id === clientId)[mode];
          for (const entry of removed) target.splice(Math.min(entry.index, target.length), 0, P.clone(entry.item));
        })
      )
        return false;
      restoreDrafts();
      render();
      return true;
    });
    renderStatus();
    return true;
  }
  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function localDrafts() {
    return Object.fromEntries(draftKeys.map(key => [key, localStorage.getItem(key)]));
  }
  function backupText() {
    const value = JSON.parse(repository.buildBackup(store, new Date().toISOString()));
    value.rascunhosLocais = localDrafts();
    return JSON.stringify(value);
  }
  // Devolve onde o arquivo ficou e só termina com ele gravado. No navegador, o download é apenas
  // pedido: a página não tem como saber se ele terminou.
  async function safetyFile(name, text) {
    if (native) {
      const path = await host.saveFile(name, text);
      if (!path) throw Error("Gravação não confirmada.");
      return path;
    }
    // Um download do navegador não confirma persistência.
    const key = "precificador-rapido.antes.v1";
    localStorage.setItem(key, text);
    if (localStorage.getItem(key) !== text) throw Error("Cópia local indisponível.");
    return key;
  }
  async function saveFile(name, text) {
    if (native) return host.saveFile(name, text);
    download(name, text);
    return "Downloads do navegador";
  }
  const fileName = kind => `precificador-${kind}-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.json`;
  async function exportBackup() {
    const now = new Date().toISOString(),
      saved = store;
    try {
      if (repository.damaged) {
        const where = await saveFile("precificador-historico-preservado.json", repository.damagedText);
        if (native) notify(`Histórico preservado em ${where}.`);
        return;
      }
      const where = await saveFile(fileName("backup"), backupText());
      repository.markBackup(saved, now, where);
      renderStatus();
      notify(native ? `Backup salvo em ${where}.` : "Backup solicitado. Confira o arquivo nos downloads do navegador.");
    } catch (error) {
      notify(`O arquivo não foi salvo: ${reason(error)}`, "error");
    }
  }
  let automaticFailed = false;
  /** Arquivo do dia, pedido pelo app depois de cada gravação. Sem aviso quando dá certo. */
  async function automaticBackup(name) {
    if (repository.empty || repository.damaged || !native) return null;
    const now = new Date().toISOString(),
      saved = store;
    try {
      const where = await (host.saveDailyFile
        ? host.saveDailyFile(name, backupText())
        : host.saveFile(name, backupText()));
      repository.markBackup(saved, now, where);
      automaticFailed = false;
      renderStatus();
      return where;
    } catch (error) {
      if (!automaticFailed)
        notify(`O backup automático não foi feito: ${reason(error)}. Use Exportar backup, em Backup.`, "error");
      automaticFailed = true;
      throw error;
    }
  }
  async function importFile(file) {
    if (!file || busy) return;
    if (file.size > 64 * 1024 * 1024) {
      notify("O arquivo é grande demais para um backup.", "error");
      return;
    }
    let text;
    try {
      text = await file.text();
    } catch (_) {
      notify("Não foi possível ler o arquivo.", "error");
      return;
    }
    const backup = readBackup(text);
    if (backup.ok) await importBackup(backup, file.name);
    else notify(backup.error, "error");
  }
  async function importBackup(backup, file) {
    if (!sheet.canSwitch()) return;
    const pending = () => store.clients.some(client => sheet.hasPending(client.id));
    if (pending()) {
      notify("Salve ou desfaça as alterações pendentes antes de importar um backup.", "error");
      return;
    }
    const opening = repository.empty;
    const mode = opening || repository.damaged ? "replace" : $("import-mode").value;
    let initial;
    try {
      initial = revision();
    } catch (_) {
      notify("Não foi possível conferir os dados. Importação cancelada.", "error");
      return;
    }
    const before = JSON.stringify(store),
      currentDrafts = localDrafts();
    const changed = () => {
      try {
        return revision() !== initial || JSON.stringify(store) !== before || pending();
      } catch (_) {
        return true;
      }
    };
    // Um histórico gravado como texto vazio não tem o que copiar (e o app recusa arquivo vazio).
    const nothingToLose = opening && draftKeys.every(key => currentDrafts[key] === null),
      blank = repository.damagedText === "";
    let imported = backup.store,
      result = describe(backup.store);
    let drafts = backup.drafts || { ...currentDrafts, [draftKeys[0]]: null };
    if (mode === "merge") {
      const twins = sameName(store, backup.store);
      const join =
        twins.length > 0 &&
        (await ask({
          title: "Juntar clientes com o mesmo nome?",
          description: `${twins.map(client => client.name).join(", ")}: já existe aqui e também está no arquivo. Juntar põe as precificações do arquivo no cliente daqui. Manter separados cria outro cliente com “(do backup)” no nome.`,
          confirm: "Juntar",
          cancel: "Manter separados",
        }));
      const merged = mergeStores(store, backup.store, join);
      imported = merged.store;
      result = describeMerge(merged);
      try {
        drafts = mergeDrafts(currentDrafts, backup.drafts, merged);
      } catch (_) {
        notify("Os rascunhos atuais precisam ser conferidos antes de mesclar o backup.", "error");
        return;
      }
    }
    if (!nothingToLose) {
      const lost =
        repository.damaged && currentDrafts[draftKeys[0]]?.includes('"id"')
          ? " Alterações ainda não salvas na planilha serão descartadas."
          : "";
      const safety = blank
        ? ""
        : native
          ? `Antes, uma cópia dos dados atuais é salva em ${FOLDER}. Se ela não puder ser salva, nada muda.`
          : "Uma cópia de segurança será baixada antes de continuar.";
      const accepted = await ask({
        title: mode === "merge" ? "Mesclar backup?" : "Substituir pelos dados do backup?",
        description:
          `${mode === "merge" ? result : `O arquivo, de ${stamp(backup.exportedAt)}, tem ${result}. Os clientes e preços daqui serão substituídos.${lost}`} ${safety}`.trim(),
        confirm: "Importar backup",
        danger: mode !== "merge",
      });
      if (!accepted) return;
    }
    const stale = "Os dados mudaram durante a revisão. Nada foi alterado; escolha o arquivo novamente.";
    if (changed()) {
      notify(stale, "error");
      return;
    }
    busy = true;
    render();
    try {
      let where = "";
      if (!nothingToLose && !blank) {
        try {
          where = await safetyFile(
            repository.damaged ? "precificador-historico-preservado.json" : fileName("seguranca"),
            repository.damaged ? repository.damagedText : backupText(),
          );
        } catch (error) {
          notify(`A cópia de segurança não foi salva: ${reason(error)}. Nada foi alterado.`, "error");
          return;
        }
        if (changed()) {
          notify(stale, "error");
          return;
        }
      }
      host?.keepPrevious?.();
      const applied = repository.applyImport({
        store: imported,
        presets: mode === "merge" ? repository.readPresets() : backup.presets,
        localDrafts: drafts,
        exportedAt: backup.exportedAt,
        file,
        safetyPath: where,
        damagedCopyPath: repository.damaged ? where || "histórico vazio, sem cópia" : undefined,
      });
      if (!applied.ok) {
        paused = !repository.writable;
        notify(applied.error, "error");
        return;
      }
      if (mode === "merge")
        repository.markBackup(backup.store, backup.exportedAt, file, backup.presets || repository.readPresets());
      store = imported;
      persisted = imported;
      projectCatalog();
      paused = false;
      undo = null;
      $("undo-last").hidden = true;
      sheet.reloadDrafts();
      go("excel");
      notify(
        `${mode === "merge" ? `Backup mesclado. ${result}` : `Backup importado: ${result}.`}${where ? ` Os dados de antes estão em ${where}.` : ""}`,
      );
      if (opening) register();
      host?.onSave?.();
    } catch (error) {
      notify(error.message || "Não foi possível concluir a importação.", "error");
    } finally {
      busy = false;
      render();
    }
  }

  // ---- Abrir sem dados: nada é criado nem carregado sem a pessoa escolher ----
  let latest = null;
  async function offerStart() {
    const say = text => {
      $("empty-start-text").textContent = text;
    };
    if (!host?.readLatestBackup) {
      say("Escolha um arquivo de backup ou comece com a planilha vazia.");
      return;
    }
    say("Procurando o backup mais recente…");
    $("start-empty").disabled = true;
    try {
      latest = await host.readLatestBackup();
      if (!latest) {
        if (catalog.length) {
          checkingRecovery = false;
          go("excel", false);
          register();
        } else say(`Nenhum backup do Precificador foi encontrado em ${FOLDER}.`);
        return;
      }
      const backup = readBackup(latest.content);
      if (!backup.ok) {
        say(`O backup mais recente, ${latest.file}, não pôde ser aberto. ${backup.error} Escolha outro arquivo.`);
        return;
      }
      say(`O backup mais recente é de ${stamp(backup.exportedAt)}, com ${describe(backup.store)}.`);
      $("restore-latest").hidden = false;
      $("restore-latest").addEventListener("click", () => {
        if (!busy) importBackup(backup, latest.file);
      });
    } catch (error) {
      say(`Não foi possível ler ${FOLDER}: ${reason(error)}. Escolha o arquivo de backup.`);
    } finally {
      $("start-empty").disabled = false;
    }
  }
  function startEmpty() {
    if (busy || !repository.empty) return;
    busy = true;
    try {
      host?.keepPrevious?.(); // o arquivo do dia pode ser justamente o backup encontrado
      repository.save(store);
      persisted = store;
      busy = false;
      go("excel");
      if (latest) notify(`Planilha vazia criada. Os backups encontrados continuam em ${FOLDER}.`);
      register();
    } catch (error) {
      notify(`Não foi possível começar: ${reason(error)}. Nada foi alterado.`, "error");
    } finally {
      busy = false;
    }
  }
  async function incorporate(id) {
    if (readOnly() || !sheet.canSwitch()) return;
    const client = store.clients.find(item => item.id === id);
    if (!client || shared(id) || !host?.adoptClient) return;
    const accepted = await ask({
      title: `Adicionar ${client.name} a Vendas e Ads?`,
      description: "O vínculo preserva os preços já cadastrados. O cliente começa sem lançamentos de Vendas e Ads.",
      confirm: "Adicionar",
    });
    if (!accepted) return;
    busy = true;
    try {
      await host.adoptClient(id, client.name);
      projectCatalog();
      notify("Cliente adicionado ao cadastro unificado.");
    } catch (error) {
      notify(reason(error), "error");
    } finally {
      busy = false;
      render();
    }
  }

  function register() {
    host?.register?.({
      setTheme: theme => paintTheme(globalThis.PricingAppearance.theme(theme)),
      hasSavedBase: () => !repository.empty && !repository.damaged,
      refreshCatalog: () => {
        if (!busy && !modalResolve && sheet.canSwitch()) {
          projectCatalog();
          go(area, false);
        }
      },
      hasPending: () => sheet.pendingSummary().count > 0,
      pending: sheet.pendingSummary,
      activeClient: () => (needsStart() ? null : owner().id),
      // Pedido pela barra do topo: a planilha pausada ou no meio de uma pergunta continua onde está.
      openClient: id => {
        if (busy || modalResolve || readOnly()) return false;
        return id === store.activeClientId || switchClient(id);
      },
      openSection: name => {
        if (!busy && !modalResolve) go(name);
      },
      save: saveShortcut,
      saveAll: () => {
        if (busy || modalResolve || readOnly()) return false;
        if (area !== "excel") go("excel");
        return sheet.saveAll();
      },
      changedSinceBackup: () =>
        !repository.damaged && repository.readMeta().backupFingerprint !== repository.contentFingerprint,
      automaticBackup: automaticBackup,
    });
  }

  function saveShortcut() {
    if (busy || modalResolve || area !== "excel" || document.querySelector("dialog[open]")) return false;
    return sheet.saveHere();
  }
  // Os atalhos apertados aqui dentro não chegam sozinhos à barra do topo.
  document.addEventListener("keydown", event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === "s") {
      event.preventDefault();
      saveShortcut();
    } else if (key === "k" && host?.shortcut) {
      event.preventDefault();
      if (!document.querySelector("dialog[open]")) host.shortcut("palette");
    }
  });
  $("modal-cancel").addEventListener("click", () => finishModal(false));
  $("modal").addEventListener("cancel", event => {
    event.preventDefault();
    finishModal(false);
  });
  $("sidebar-client").addEventListener("change", event => {
    if (!switchClient(event.target.value)) event.target.value = store.activeClientId;
  });
  $("new-client").addEventListener("click", createClient);
  $("clients-body").addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.clientOpen) {
      if (switchClient(button.dataset.clientOpen)) go("excel");
    } else if (button.dataset.clientCopy) copyClient(button.dataset.clientCopy);
    else if (button.dataset.clientRename) renameClient(button.dataset.clientRename);
    else if (button.dataset.clientIncorporate) incorporate(button.dataset.clientIncorporate);
    else if (button.dataset.clientDelete) deleteClient(button.dataset.clientDelete);
  });
  $("undo-last").addEventListener("click", runUndo);
  // Com o sistema em volta, quem escolhe o tema é a barra do topo: o botão daqui some.
  const hostedTheme = () => globalThis.PricingAppearance.hostTheme(host);
  function paintTheme(theme) {
    document.documentElement.dataset.theme = theme;
    $("theme-toggle").hidden = hostedTheme() !== null;
    $("theme-toggle").setAttribute("aria-pressed", String(theme === "dark"));
    $("theme-toggle").textContent = theme === "dark" ? "Tema escuro" : "Tema claro";
  }
  $("theme-toggle").addEventListener("click", () => {
    const next = globalThis.PricingAppearance.theme(viewChoice("tema")) === "dark" ? "light" : "dark";
    setViewChoice("tema", next);
    paintTheme(next);
  });
  $("menu-toggle").addEventListener("click", () => {
    const collapsed = globalThis.PricingAppearance.menu(viewChoice("menu")) === "aberto";
    setViewChoice("menu", collapsed ? "recolhido" : "aberto");
    paintMenu(collapsed);
    window.dispatchEvent(new Event("resize")); // a planilha mede a largura disponível
  });
  document.addEventListener("keydown", event => {
    if (
      event.ctrlKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === "z" &&
      !event.target.closest("input,textarea,select,[contenteditable]")
    ) {
      event.preventDefault();
      runUndo();
    }
  });
  $("report-print").addEventListener("click", () => window.print());
  $("report-close").addEventListener("click", () => $("report-dialog").close());
  $("export-backup").addEventListener("click", exportBackup);
  for (const id of ["import-backup", "choose-backup"])
    $(id).addEventListener("click", () => {
      $("import-file").value = "";
      $("import-file").click();
    });
  $("start-empty").addEventListener("click", startEmpty);
  $("import-file").addEventListener("change", event => importFile(event.target.files[0]));
  window.addEventListener("hashchange", () => go(location.hash.slice(1)));
  window.addEventListener("beforeunload", event => {
    if (sheet.hasUnstoredDrafts() || (!native && sheet.pendingSummary().count)) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  window.addEventListener("pagehide", () => host?.onLeave?.());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) host?.onLeave?.();
  });
  window.addEventListener("storage", event => {
    if ([repository.key, "precificador-rapido.presets.v1"].includes(event.key) || event.key === null) {
      paused = true;
      render();
    }
  });
  projectCatalog();
  sheet.bind();
  paintMenu(globalThis.PricingAppearance.menu(viewChoice("menu")) === "recolhido");
  paintTheme(hostedTheme() ?? globalThis.PricingAppearance.theme(viewChoice("tema")));
  if (native) {
    $("backup-note").textContent =
      `Salva um arquivo em ${FOLDER} com clientes, preços, marketplaces, taxas e rascunhos. O app também refaz sozinho o arquivo do dia depois de cada gravação. Antes de excluir, importar ou desfazer, o programa confirma a gravação de uma cópia de segurança.`;
    $("import-note").textContent =
      `Antes de importar, uma cópia dos dados atuais é salva em ${FOLDER}. Se ela não puder ser salva, nada muda.`;
  }
  checkingRecovery = repository.empty && !!host?.readLatestBackup && catalog.length > 0;
  go(location.hash.slice(1), false);
  if (needsStart()) offerStart();
  else register();
})();
