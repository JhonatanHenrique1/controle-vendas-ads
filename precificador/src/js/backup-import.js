// Leitura de um backup e regras para juntá-lo aos dados atuais. Sem tela: quem pergunta é o shell.js.
(function (root) {
  "use strict";
  const P = root.Pricing;
  const draftKeys = [
    "precificador-rapido.planilha-live.v1",
    "precificador-rapido.rascunhos.v1",
    "precificador-rapido.simulacoes.v1",
  ];
  const norm = value =>
    String(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  const plural = (total, one, many) => `${total} ${total === 1 ? one : many}`;
  const countRows = store =>
    store.clients.reduce((sum, client) => sum + client.live.length + client.marketplace.length, 0);
  const describe = store =>
    `${plural(store.clients.length, "cliente", "clientes")} e ${plural(countRows(store), "precificação", "precificações")}`;

  function validDraft(key, text) {
    if (typeof text !== "string" || text.length > 5_000_000) return false;
    const json = JSON.parse(text);
    const pairsValid = pairs =>
      Array.isArray(pairs) &&
      pairs.every(
        pair => Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" && Array.isArray(pair[1]),
      );
    if (key === draftKeys[0]) {
      return (
        json?.version === 1 &&
        pairsValid(json.clients) &&
        json.clients.every(([, items]) =>
          items.every(item => item && typeof item.id === "string" && item.values && typeof item.values === "object"),
        )
      );
    }
    if (key === draftKeys[1])
      return json?.versao === 1 && json.entries && typeof json.entries === "object" && !Array.isArray(json.entries);
    return (
      json?.versao === 1 &&
      pairsValid(json.scopes) &&
      json.scopes.every(([, items]) =>
        items.every(
          item => Array.isArray(item) && typeof item[0] === "string" && item[1] && typeof item[1] === "object",
        ),
      )
    );
  }
  // { ok, store, presets, exportedAt, drafts } ou { ok: false, error } com o texto para a tela.
  function readBackup(text) {
    const parsed = root.PricingStorage.parseBackup(text);
    if (!parsed.ok) return parsed;
    if (parsed.presetProblems.length)
      return { ok: false, error: "Há taxas inválidas no arquivo. Confira o backup antes de importar." };
    const raw = JSON.parse(text).rascunhosLocais;
    if (raw === undefined) return { ...parsed, drafts: null };
    const badDrafts = { ok: false, error: "O backup contém rascunhos em formato inválido." };
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(key => !draftKeys.includes(key)))
      return badDrafts;
    const drafts = Object.fromEntries(draftKeys.map(key => [key, raw[key] ?? null]));
    try {
      if (Object.entries(drafts).some(([key, value]) => value !== null && !validDraft(key, value))) return badDrafts;
    } catch (_) {
      return badDrafts;
    }
    return { ...parsed, drafts };
  }

  // Clientes do arquivo com o nome de um cliente daqui, mas criados separadamente (outro id).
  function sameName(current, imported) {
    return imported.clients.filter(
      incoming =>
        !current.clients.some(client => client.id === incoming.id) &&
        current.clients.some(client => norm(client.name) === norm(incoming.name)),
    );
  }
  function freeName(name, clients) {
    const used = new Set(clients.map(client => norm(client.name)));
    if (!used.has(norm(name))) return name;
    for (let copy = 1; ; copy++) {
      const suffix = copy === 1 ? " (do backup)" : ` (do backup ${copy})`;
      const candidate = name.slice(0, 100 - suffix.length) + suffix;
      if (!used.has(norm(candidate))) return candidate;
    }
  }
  // Só entram precificações e clientes que não existem aqui. O que já existe nunca é trocado.
  // Bases com a mesma carga inicial repetem ids de linha: num cliente novo a linha entra com outro id,
  // senão ele ficaria sem ela. Esse id vem do cliente e da linha do arquivo: juntar de novo reconhece a
  // linha em vez de repeti-la. `copied`: cliente daqui -> id no arquivo -> a linha de lá e a daqui.
  function mergeStores(current, imported, join) {
    const next = P.clone(current);
    const known = new Set(next.clients.flatMap(client => [...client.live, ...client.marketplace]).map(item => item.id));
    const result = {
      store: next,
      moved: new Map(),
      copied: new Map(),
      newClients: 0,
      added: 0,
      kept: 0,
      keptSettings: [],
    };
    for (const incoming of imported.clients) {
      let target =
        next.clients.find(client => client.id === incoming.id) ||
        (join && next.clients.find(client => norm(client.name) === norm(incoming.name)));
      const isNew = !target,
        copied = new Map();
      if (isNew) {
        target = { ...P.clone(incoming), name: freeName(incoming.name, next.clients), live: [], marketplace: [] };
        next.clients.push(target);
        result.newClients++;
      } else {
        if (target.id !== incoming.id) result.moved.set(incoming.id, target.id);
        const settings = client => JSON.stringify([client.rateOverrides ?? null, client.worksheetChannels ?? null]);
        if ((incoming.rateOverrides || incoming.worksheetChannels) && settings(incoming) !== settings(target))
          result.keptSettings.push(target.name);
      }
      for (const mode of ["live", "marketplace"])
        for (const item of incoming[mode]) {
          const repeated = known.has(item.id),
            copyId = `${incoming.id}:${item.id}`;
          const before = isNew ? null : target[mode].find(row => row.id === copyId);
          if (before)
            copied.set(item.id, {
              from: item,
              to: before,
              same: JSON.stringify(before.draft) === JSON.stringify(item.draft),
            });
          if (before || (repeated && !isNew)) {
            result.kept++;
            continue;
          }
          const row = repeated ? root.PricingRules.copyItem(item, known.has(copyId) ? P.uid() : copyId) : P.clone(item);
          if (repeated) copied.set(item.id, { from: item, to: row, same: true });
          target[mode].push(row);
          known.add(row.id);
          result.added++;
        }
      if (copied.size) result.copied.set(incoming.id, copied);
    }
    for (const key of ["worksheetImports", "worksheetPadroes", "worksheetPrecos"])
      if (Array.isArray(imported[key])) next[key] = [...new Set([...(next[key] || []), ...imported[key]])];
    return result;
  }
  function describeMerge({ newClients, added, kept, keptSettings }) {
    return [
      `Entram ${plural(added, "precificação", "precificações")}${newClients ? ` e ${plural(newClients, "cliente novo", "clientes novos")}` : ""}.`,
      kept
        ? plural(
            kept,
            "precificação que já existe aqui fica como está.",
            "precificações que já existem aqui ficam como estão.",
          )
        : "",
      keptSettings.length
        ? `Taxas e marketplaces de ${keptSettings.join(", ")} não mudam: os do arquivo não entram.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  // O rascunho de uma linha que entrou com outro id acompanha a linha.
  function draftOf(entry, copied) {
    const pair = copied?.get(entry.id),
      sign = root.PricingRules.signature;
    if (!pair) return entry;
    return {
      ...entry,
      id: pair.to.id,
      originalHash: pair.same && entry.originalHash === sign(pair.from) ? sign(pair.to) : entry.originalHash,
    };
  }
  // `moved`: cliente do arquivo que foi juntado a outro daqui; os rascunhos dele vão junto.
  function mergeDrafts(current, incoming, { moved, copied }) {
    if (!incoming) return current;
    const result = { ...current };
    for (const key of draftKeys) {
      if (!incoming[key]) continue;
      const right = JSON.parse(incoming[key]);
      if (key === draftKeys[0]) {
        const owners = new Map();
        for (const [id, items] of right.clients)
          owners.set(moved.get(id) ?? id, [
            ...(owners.get(moved.get(id) ?? id) || []),
            ...items.map(entry => draftOf(entry, copied.get(id))),
          ]);
        right.clients = [...owners];
      }
      if (!current[key]) {
        result[key] = JSON.stringify(right);
        continue;
      }
      const left = JSON.parse(current[key]);
      if (key === draftKeys[1]) {
        result[key] = JSON.stringify({ ...right, entries: { ...right.entries, ...left.entries } });
        continue;
      }
      const field = key === draftKeys[0] ? "clients" : "scopes";
      const merged = new Map(right[field]);
      for (const [id, items] of left[field]) {
        const values = new Map((merged.get(id) || []).map(item => [key === draftKeys[0] ? item.id : item[0], item]));
        for (const item of items) values.set(key === draftKeys[0] ? item.id : item[0], item);
        merged.set(id, [...values.values()]);
      }
      result[key] = JSON.stringify({ ...right, [field]: [...merged] });
    }
    return result;
  }
  root.PricingImport = { draftKeys, norm, describe, readBackup, sameName, mergeStores, describeMerge, mergeDrafts };
})(globalThis);
