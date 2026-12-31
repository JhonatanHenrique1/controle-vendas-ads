(function (root, factory) {
  const api = factory(root.Pricing || require("./domain.js"));
  root.PricingReverse = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis, function (P) {
  "use strict";
  const limit = 100000000000n;
  const ceil = (n, d) => (n + d - 1n) / d;
  const input = cents => P.formatBR(Number(cents) / 100);

  function solve(draft, goal) {
    const probe = P.calculate({ ...draft, price: "100,00" }, "marketplace");
    if (
      !probe.valid ||
      !goal ||
      !["margin", "profit"].includes(goal.kind) ||
      !Number.isFinite(goal.value) ||
      goal.value < 0 ||
      (goal.kind === "margin" && goal.value >= 100)
    )
      return null;
    const charges = [probe.rates.commission, probe.rates.tax, probe.rates.affiliate, probe.rates.adsPercent]
      .filter(rate => rate > 0)
      .map(rate => P.fraction(rate));
    const target = P.fraction(goal.kind === "margin" ? goal.value : 0);
    const scale = [target, ...charges].reduce(
      (largest, part) => (part.denominator > largest ? part.denominator : largest),
      1n,
    );
    const denominator = 100n * scale;
    const numerators = charges.map(rate => rate.numerator * (scale / rate.denominator));
    const targetRate = target.numerator * (scale / target.denominator);
    const share = denominator - numerators.reduce((sum, rate) => sum + rate, targetRate);
    if (share <= 0n) return { impossible: true };
    const fixed = BigInt(probe.cost) + BigInt(probe.fixed) + BigInt(probe.shipping) + BigInt(probe.adsFixed);
    const profit = goal.kind === "profit" ? P.toCents(goal.value) : 0n;
    if (profit === null) return null;

    // Cada taxa arredondada erra no máximo meio centavo. Procura só no intervalo em que o
    // arredondamento pode mudar o resultado, que nem sempre sobe junto com o preço.
    const amount = (fixed + profit) * denominator;
    const tolerance = (BigInt(numerators.length) * denominator) / 2n;
    const start = amount > tolerance ? ceil(amount - tolerance, share) : 1n;
    const end = ceil(amount + tolerance, share);
    const scanEnd = start + 20000n < end ? start + 20000n : end;
    for (let price = start; price <= scanEnd && price <= limit; price++) {
      const deductions = numerators.reduce((sum, rate) => sum + (price * rate + denominator / 2n) / denominator, fixed);
      if ((price - deductions - profit) * denominator < price * targetRate) continue;
      const result = P.calculate({ ...draft, price: input(price) }, "marketplace");
      return result.valid ? { price: Number(price), result } : { impossible: true };
    }
    if (scanEnd < end && end <= limit) {
      const result = P.calculate({ ...draft, price: input(end) }, "marketplace");
      if (result.valid) return { price: Number(end), result, conservative: true };
    }
    return { impossible: true };
  }

  return { solve };
});
