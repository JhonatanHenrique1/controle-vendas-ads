(function (root) {
  "use strict";
  const P = root.Pricing;
  // A quantidade descreve a venda; os valores digitados e as contas continuam sendo do total.
  function pairsCount(draft) {
    const value = draft && draft.pairs;
    if (value === undefined) return 1; // Registros e backups antigos.
    return typeof value === "string" && /^[1-4]$/.test(value) ? Number(value) : null;
  }
  function divideCents(cents, pairs) {
    if (!Number.isSafeInteger(cents) || !Number.isInteger(pairs) || pairs < 1 || pairs > 4) return null;
    const absolute = BigInt(cents < 0 ? -cents : cents),
      quantity = BigInt(pairs);
    const rounded = (absolute * 2n + quantity) / (quantity * 2n);
    return Number(rounded) * (cents < 0 ? -1 : 1);
  }
  function perPair(result, draft) {
    const pairs = pairsCount(draft);
    if (!pairs || !result || !result.valid) return null;
    return { pairs, profit: divideCents(result.profit, pairs), returnValue: divideCents(result.returnValue, pairs) };
  }
  const createDraft = P.createDraft;
  P.createDraft = function (mode, blank) {
    return Object.assign(createDraft(mode, blank), { pairs: "1" });
  };
  P.pairsCount = pairsCount;
  P.perPair = perPair;
})(globalThis);
