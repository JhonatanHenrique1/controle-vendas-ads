import { describe, expect, it } from "vitest";
import { readTextSize, saveTextSize, TEXT_SIZES } from "./textSize";

const memory = (initial: string | null = null) => {
  let value = initial;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next;
    },
  };
};

describe("tamanho do texto", () => {
  it("guarda a escolha e volta a ela na próxima abertura", () => {
    const storage = memory();
    saveTextSize(storage, "maior");
    expect(readTextSize(storage)).toBe("maior");
  });

  it("valor desconhecido ou armazenamento bloqueado abre no normal", () => {
    expect(readTextSize(memory("gigante"))).toBe("normal");
    expect(readTextSize(memory())).toBe("normal");
    const blocked = {
      getItem: () => {
        throw Error("bloqueado");
      },
      setItem: () => {
        throw Error("bloqueado");
      },
    };
    expect(readTextSize(blocked)).toBe("normal");
    expect(() => saveTextSize(blocked, "grande")).not.toThrow();
  });

  it("o normal não muda nada e os outros só aumentam", () => {
    expect(TEXT_SIZES.map(size => size.zoom)).toEqual([1, 1.1, 1.25]);
  });
});
