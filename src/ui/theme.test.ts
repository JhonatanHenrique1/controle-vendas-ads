import { expect, it } from "vitest";
import { otherTheme, readTheme, saveTheme, themeLabel } from "./theme";

const storage = (value: string | null) => ({ getItem: () => value });

it("sem escolha guardada, ou com valor estranho, o sistema abre no tema escuro de sempre", () => {
  expect(readTheme(storage(null))).toBe("dark");
  expect(readTheme(storage("azul"))).toBe("dark");
  expect(
    readTheme({
      getItem: () => {
        throw new Error("bloqueado");
      },
    }),
  ).toBe("dark");
});

it("a escolha do tema claro volta na próxima abertura", () => {
  const saved: Record<string, string> = {};
  saveTheme(
    {
      setItem: (key, value) => {
        saved[key] = value;
      },
    },
    "light",
  );
  expect(saved).toEqual({ "controle.tema": "light" });
  expect(readTheme({ getItem: key => saved[key] ?? null })).toBe("light");
});

it("o botão alterna entre os dois temas e diz qual está em uso", () => {
  expect(otherTheme("dark")).toBe("light");
  expect(otherTheme("light")).toBe("dark");
  expect(themeLabel("dark")).toBe("Tema escuro");
  expect(themeLabel("light")).toBe("Tema claro");
});
