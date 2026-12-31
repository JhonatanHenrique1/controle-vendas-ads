import { describe, expect, it } from "vitest";
import { backupFileName, localDayKey, localStampKey } from "./backup";

describe("nomes dos arquivos de backup", () => {
  it("usam a data e a hora locais", () => {
    expect(backupFileName(new Date(2026, 9, 26, 23, 59))).toBe("controle-vendas-ads-backup-2026-10-26.json");
    expect(localDayKey(new Date(2026, 9, 27, 23, 59))).toBe("2026-10-27");
    expect(localDayKey(new Date(2026, 0, 5, 0, 1))).toBe("2026-01-05");
    expect(localStampKey(new Date(2026, 9, 27, 9, 5, 7))).toBe("2026-10-27-090507");
  });
});
