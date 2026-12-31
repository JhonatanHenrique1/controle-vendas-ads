import { expect, it } from "vitest";
import { liveRow, liveTotal } from "./quickLive";

const flat = (text: string) => text.replace(/\u00a0/g, " ");
const draft = (pairs: string, revenue: string, ads: string) => ({ pairs, revenue, ads });

it("mostra Ads por par e Ads % do que está digitado", () => {
  const row = liveRow(draft("120", "12.000,00", "600,00"));
  expect(flat(row.ticket)).toBe("R$ 100,00 por par");
  expect(flat(row.adsPerPair)).toBe("Ads R$ 5,00 por par");
  expect(row.adsShare).toBe("Ads 5,0% do faturamento");
});

it("sem pares ou sem faturamento não inventa conta", () => {
  const row = liveRow(draft("0", "0,00", "50,00"));
  expect(row.adsPerPair).toBe("Ads — por par");
  expect(row.adsShare).toBe("Ads — do faturamento");
  expect(liveRow(draft("", "abc", "")).ticket).toBe("— por par");
});

it("o total soma os canais e refaz as contas com os totais, não com as médias", () => {
  const total = liveTotal([draft("100", "10.000,00", "300,00"), draft("300", "15.000,00", "1.200,00")]);
  expect(total.pairs).toBe("400");
  expect(flat(total.revenue)).toBe("R$ 25.000,00");
  expect(flat(total.ads)).toBe("R$ 1.500,00");
  expect(flat(total.row.adsPerPair)).toBe("Ads R$ 3,75 por par");
  expect(total.row.adsShare).toBe("Ads 6,0% do faturamento");
  expect(total.skipped).toBe(0);
});

it("campo vazio conta como zero; campo ilegível fica de fora e é avisado", () => {
  const total = liveTotal([draft("100", "10.000,00", "300,00"), draft("", "", ""), draft("10", "x", "5,00")]);
  expect(total.pairs).toBe("100");
  expect(flat(total.ads)).toBe("R$ 300,00");
  expect(total.skipped).toBe(1);
});

it("faturamento acima de um milhão continua exato", () => {
  const total = liveTotal([draft("12480", "1.284.500,00", "91.200,00"), draft("1", "0,01", "0,00")]);
  expect(flat(total.revenue)).toBe("R$ 1.284.500,01");
  expect(total.row.adsShare).toBe("Ads 7,1% do faturamento");
});
