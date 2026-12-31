import { expect, it } from "vitest";
import page from "../../precificador/src/index.html?raw";
import { AREAS } from "./areaRoles";

it("cada aba tem um subtítulo de uma linha dizendo para que serve", () => {
  expect(AREAS.map(area => area.id)).toEqual(["inicio", "vendas", "consolidado", "precificador"]);
  for (const { role } of AREAS) {
    expect(role.length).toBeGreaterThan(30);
    expect(role.length).toBeLessThanOrEqual(80);
    expect(role).toMatch(/^[^.]+\.$/);
  }
});

it("o Precificador, que é uma página à parte, usa o mesmo subtítulo", () => {
  expect(page).toContain(`<p>${AREAS.find(area => area.id === "precificador")!.role}</p>`);
});
