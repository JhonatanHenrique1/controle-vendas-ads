import { describe, expect, it } from "vitest";
import { sampleBase, TODAY } from "../testing/sampleBase";
import { goalKey } from "./goal";
import { clientOverviews } from "./home";
import { clientStatus, sortOverviews } from "./homeStatus";
import { limitKey, type Workspace } from "./marketplace";

const DEC = { year: 2026, month: 12 };
const withBase = (change: (base: Workspace) => Workspace) => change(sampleBase());
const status = (base: Workspace, id = "beta") => clientStatus(base, id, DEC, TODAY);

describe("status do cliente no Início", () => {
  it("sem teto e sem meta não há o que julgar", () => {
    expect(status(sampleBase())).toEqual({ level: "neutral", reasons: [] });
  });

  it("Ads: amarelo a partir de 80% do teto, vermelho acima dele", () => {
    const limit = (cents: number) =>
      withBase(base => ({ ...base, limits: { ...base.limits, [limitKey("beta", DEC)]: cents } }));
    // A Loja Beta gasta perto de R$ 3,44 por par em dezembro.
    expect(status(limit(1000)).level).toBe("ok");
    expect(status(limit(400))).toMatchObject({
      level: "attention",
      reasons: [expect.stringMatching(/^Ads em 8\d,\d% do teto$/)],
    });
    expect(status(limit(300))).toMatchObject({
      level: "critical",
      reasons: [expect.stringMatching(/^Ads acima do teto/)],
    });
  });

  it("meta: amarelo até 10 pontos atrás do ritmo, vermelho além disso", () => {
    const goal = (cents: number) => withBase(base => ({ ...base, goals: { [goalKey("beta", DEC)]: cents } }));
    // R$ 13.895,05 em 13 de 31 dias (41,9% do mês).
    expect(status(goal(3_000_000)).level).toBe("ok");
    expect(status(goal(4_000_000))).toMatchObject({ level: "attention", reasons: ["Meta atrás do ritmo do mês"] });
    expect(status(goal(9_000_000))).toMatchObject({
      level: "critical",
      reasons: ["Meta mais de 10 pontos atrás do ritmo"],
    });
  });

  it("o pior sinal decide a cor e os motivos aparecem do mais grave para o mais leve", () => {
    const base = withBase(b => ({
      ...b,
      limits: { ...b.limits, [limitKey("beta", DEC)]: 400 },
      goals: { [goalKey("beta", DEC)]: 9_000_000 },
    }));
    expect(status(base)).toMatchObject({
      level: "critical",
      reasons: ["Meta mais de 10 pontos atrás do ritmo", expect.stringMatching(/^Ads em 8/)],
    });
  });
});

describe("ordenação dos clientes", () => {
  const base = withBase(b => ({ ...b, goals: { [goalKey("beta", DEC)]: 9_000_000 } }));
  const items = clientOverviews(base, DEC, TODAY);
  const order = (mode: Parameters<typeof sortOverviews>[1]) =>
    sortOverviews(items, mode, id => clientStatus(base, id, DEC, TODAY).level).map(item => item.client.id);

  it("cadastro mantém a ordem; urgência põe vermelho primeiro", () => {
    expect(order("registered")).toEqual(["alfa", "beta"]);
    expect(order("urgency")).toEqual(["beta", "alfa"]);
  });
  it("maior faturamento, maior queda e maior Ads %", () => {
    const by = (value: (item: (typeof items)[number]) => number) =>
      [...items].sort((a, b) => value(b) - value(a)).map(item => item.client.id);
    expect(order("revenue")).toEqual(by(item => item.view.record?.revenueCents ?? -1));
    expect(order("adsShare")).toEqual(by(item => (item.share ? Number(item.share.num) / Number(item.share.den) : -1)));
    const change = (item: (typeof items)[number]) => {
      const v = item.view.variations?.revenue;
      return v?.available ? Number(v.tenthsOfPercent) : Infinity;
    };
    expect(order("drop")).toEqual([...items].sort((a, b) => change(a) - change(b)).map(item => item.client.id));
  });
});
