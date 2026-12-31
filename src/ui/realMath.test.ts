import { describe, expect, it } from "vitest";
import { buildMonthView } from "../domain/metrics";
import { ratio } from "../domain/ratio";
import {
  adsPerPairMath,
  budgetMath,
  changeMath,
  perDayMath,
  projectionMath,
  roasMath,
  ticketMath,
  valueChangeMath,
} from "./realMath";

// O Intl separa "R$" do número com espaço que não quebra.
const plain = (text: string | null) => text?.replace(/\u00a0/g, " ") ?? null;
const TODAY = { year: 2026, month: 12, day: 14 };
const month = (at: number, pairsSold: number, revenueCents: number, adsSpendCents: number, throughDay?: number) =>
  ({ year: 2026, month: at, pairsSold, revenueCents, adsSpendCents, ...(throughDay ? { throughDay } : {}) }) as never;
const view = (rows: never[], at = 12) => buildMonthView(rows, { year: 2026, month: at }, TODAY);

describe("a conta com os números da tela", () => {
  it("médias, retorno, Ads por par e ticket", () => {
    expect(plain(perDayMath("revenue", 800_000, 12))).toBe("R$ 8.000,00 ÷ 12 dias = R$ 666,67 por dia");
    expect(plain(perDayMath("pairs", 320, 1))).toBe("320 pares ÷ 1 dia = 320,0 por dia");
    expect(plain(roasMath(800_000, 50_000))).toBe("R$ 8.000,00 ÷ R$ 500,00 = 16,00x; o Ads foi 6,3% do faturamento");
    expect(plain(adsPerPairMath(50_000, 320))).toBe("R$ 500,00 ÷ 320 pares = R$ 1,56 por par");
    expect(plain(ticketMath(800_000, 320))).toBe("R$ 8.000,00 ÷ 320 pares = R$ 25,00 por par");
  });

  it("sem divisor não inventa conta", () => {
    expect(perDayMath("revenue", 800_000, 0)).toBeNull();
    expect(roasMath(800_000, 0)).toBeNull();
    expect(adsPerPairMath(50_000, 0)).toBeNull();
    expect(ticketMath(800_000, 0)).toBeNull();
  });

  it("projeção pelo ritmo", () => {
    expect(plain(projectionMath("revenue", 800_000, 13, 31))).toBe("R$ 8.000,00 ÷ 13 × 31 dias = R$ 19.076,92");
    expect(plain(projectionMath("pairs", 130, 13, 31))).toBe("130 pares ÷ 13 × 31 dias = 310 pares");
  });

  it("variação entre dois meses fechados", () => {
    const rows = [month(10, 100, 1_000_000, 90_000), month(11, 120, 800_000, 80_000)];
    expect(plain(changeMath(view(rows, 11), "revenue"))).toBe("(R$ 8.000,00 − R$ 10.000,00) ÷ R$ 10.000,00 = -20,0%");
    expect(plain(changeMath(view(rows, 11), "roas"))).toBe("(10,00x − 11,11x) ÷ 11,11x = -10,0%");
  });

  it("variação ≈ mostra antes como a base foi reduzida aos mesmos dias", () => {
    const rows = [month(11, 300, 2_000_000, 100_000), month(12, 130, 800_000, 50_000, 13)];
    expect(plain(changeMath(view(rows), "revenue"))).toBe(
      "R$ 20.000,00 ÷ 30 × 13 dias = R$ 8.666,67; (R$ 8.000,00 − R$ 8.666,67) ÷ R$ 8.666,67 = -7,7%",
    );
    // Retorno e Ads por par são razões: comparam direto, sem reduzir os dias.
    expect(changeMath(view(rows), "roas")).not.toContain("dias");
  });

  it("média de pares sai com duas casas, para a conta de variações pequenas fechar", () => {
    const rows = [month(11, 762, 2_000_000, 100_000), month(12, 331, 800_000, 50_000, 13)];
    expect(changeMath(view(rows), "avgPerDay")).toBe("(25,46 − 25,40) ÷ 25,40 = +0,2%");
  });

  it("sem mês anterior não há conta de variação", () => {
    expect(changeMath(view([month(12, 130, 800_000, 50_000, 13)]), "revenue")).toBeNull();
  });

  it("nunca mostra uma conta que não dá o percentual exibido", () => {
    const now = { defined: true, value: ratio(120) } as const,
      before = { defined: true, value: ratio(100) } as const;
    expect(valueChangeMath("pairs", now, before, { available: true, tenthsOfPercent: 200n })).toBe(
      "(120 − 100) ÷ 100 = +20,0%",
    );
    expect(valueChangeMath("pairs", now, before, { available: true, tenthsOfPercent: 199n })).toBeNull();
    expect(valueChangeMath("pairs", now, null, { available: true, tenthsOfPercent: 200n })).toBeNull();
    expect(valueChangeMath("pairs", now, before, null)).toBeNull();
  });

  it("teto de Ads: saldo e o que ainda cabe", () => {
    const budget = { capSoFar: 60_000n, spent: 45_000n, projectedCap: 143_000n, remainingMonth: 98_000n };
    expect(budgetMath(budget).map(plain)).toEqual([
      "Saldo: R$ 600,00 de teto − R$ 450,00 de Ads = R$ 150,00",
      "Ainda cabe: R$ 1.430,00 de teto projetado − R$ 450,00 de Ads = R$ 980,00",
    ]);
    expect(budgetMath({ ...budget, capSoFar: 40_000n, projectedCap: null, remainingMonth: null }).map(plain)).toEqual([
      "Acima do teto: R$ 450,00 de Ads − R$ 400,00 de teto = R$ 50,00",
    ]);
    // Teto já ultrapassado: o que cabe é zero, e não um valor negativo.
    expect(
      budgetMath({ capSoFar: 40_000n, spent: 45_000n, projectedCap: 41_000n, remainingMonth: 0n }).map(plain).at(-1),
    ).toBe("Ainda cabe: R$ 0,00, porque o Ads gasto (R$ 450,00) já passou do teto projetado (R$ 410,00)");
  });
});
