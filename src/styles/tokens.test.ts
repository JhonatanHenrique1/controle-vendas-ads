import { beforeEach, describe, expect, it } from "vitest";
import css from "./tokens.css?raw";

const LIGHT = ':root[data-theme="light"] {';
const blocks = { escuro: css.slice(0, css.indexOf(LIGHT)), claro: css.slice(css.indexOf(LIGHT)) };
let block = blocks.escuro;

function color(name: string): string {
  // O tema claro só redefine cores; o que ele não redefine vale o do escuro.
  const value =
    (new RegExp(`--color-${name}:\\s*([^;]+);`).exec(block) ??
      new RegExp(`--color-${name}:\\s*([^;]+);`).exec(blocks.escuro))?.[1]?.trim() ?? "";
  const reference = /^var\(--color-([\w-]+)\)$/.exec(value)?.[1];
  return reference ? color(reference) : value;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map(at => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map(channel => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(color(a)), luminance(color(b))].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

it("o tema claro existe e declara o esquema de cores claro", () => {
  expect(css).toContain(LIGHT);
  expect(blocks.claro).toMatch(/color-scheme:\s*light;/);
});

describe.each(["escuro", "claro"] as const)("contraste das cores do sistema, tema %s", theme => {
  beforeEach(() => {
    block = blocks[theme];
  });

  it("todo texto tem pelo menos 4,5:1 nos fundos em que aparece", () => {
    const weak = [
      "text",
      "text-strong",
      "text-muted",
      "mint",
      "lavender",
      "favorable",
      "unfavorable",
      "neutral",
      "warning",
    ]
      .flatMap(text =>
        ["page", "surface", "control", "field", "row-hover", "row-selected"].map(background => ({
          text,
          background,
          ratio: contrast(text, background),
        })),
      )
      .filter(({ ratio }) => !(ratio >= 4.5));
    expect(weak).toEqual([]);
  });

  it("a borda que mostra onde digitar ou clicar tem pelo menos 3:1", () => {
    for (const border of ["field-border", "field-border-hover"]) {
      for (const background of ["page", "surface", "control", "field"]) {
        expect(contrast(border, background), `${border} sobre ${background}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("as três camadas são cores diferentes", () => {
    expect(new Set(["page", "surface", "control"].map(color)).size).toBe(3);
  });

  it("o botão principal mantém o texto legível, parado e sob o mouse", () => {
    expect(contrast("on-primary", "primary")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("on-primary", "primary-hover")).toBeGreaterThanOrEqual(4.5);
  });
});
