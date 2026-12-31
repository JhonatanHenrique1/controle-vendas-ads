import { describe, expect, it } from "vitest";
import {
  calendarDayFromDate,
  countedDays,
  daysInMonth,
  formatDayMonth,
  formatPeriodOption,
  formatPeriodSentence,
  formatPeriodShort,
  formatPeriodTitle,
  parsePeriodKey,
  periodKey,
  periodStatus,
  previousPeriod,
} from "./period";

describe("calendário", () => {
  it("dias reais do mês, inclusive bissextos", () => {
    expect(daysInMonth({ year: 2026, month: 10 })).toBe(31);
    expect(daysInMonth({ year: 2026, month: 9 })).toBe(30);
    expect(daysInMonth({ year: 2026, month: 2 })).toBe(28);
    expect(daysInMonth({ year: 2028, month: 2 })).toBe(29);
    expect(daysInMonth({ year: 2000, month: 2 })).toBe(29);
    expect(daysInMonth({ year: 2100, month: 2 })).toBe(28);
  });

  it("mês anterior atravessa a virada de ano", () => {
    expect(previousPeriod({ year: 2026, month: 10 })).toEqual({ year: 2026, month: 9 });
    expect(previousPeriod({ year: 2026, month: 1 })).toEqual({ year: 2025, month: 12 });
  });

  it("status em relação ao mês corrente", () => {
    const today = { year: 2026, month: 10 };
    expect(periodStatus({ year: 2026, month: 9 }, today)).toBe("past");
    expect(periodStatus({ year: 2026, month: 10 }, today)).toBe("current");
    expect(periodStatus({ year: 2027, month: 1 }, today)).toBe("future");
  });

  it("mês em andamento conta do dia 1 até ontem", () => {
    const october = { year: 2026, month: 10 };
    expect(countedDays(october, { year: 2026, month: 10, day: 27 })).toBe(26);
    expect(countedDays(october, { year: 2026, month: 10, day: 15 })).toBe(14);
    expect(countedDays(october, { year: 2026, month: 10, day: 1 })).toBe(0);
  });

  it("meses encerrados contam todos os dias; meses futuros, nenhum", () => {
    const today = { year: 2026, month: 10, day: 27 };
    expect(countedDays({ year: 2026, month: 9 }, today)).toBe(30);
    expect(countedDays({ year: 2028, month: 2 }, { year: 2028, month: 3, day: 1 })).toBe(29);
    expect(countedDays({ year: 2026, month: 11 }, today)).toBe(0);
  });

  it("data de hoje a partir do relógio local", () => {
    expect(calendarDayFromDate(new Date(2026, 9, 27, 23, 59))).toEqual({
      year: 2026,
      month: 10,
      day: 27,
    });
    expect(formatDayMonth({ month: 10, day: 26 })).toBe("26/10");
  });

  it("chave YYYY-MM de ida e volta", () => {
    expect(periodKey({ year: 2026, month: 3 })).toBe("2026-03");
    expect(parsePeriodKey("2026-03")).toEqual({ year: 2026, month: 3 });
    expect(parsePeriodKey("2026-13")).toBeNull();
    expect(parsePeriodKey("abc")).toBeNull();
  });

  it("textos do período", () => {
    const october = { year: 2026, month: 10 };
    expect(formatPeriodTitle(october)).toBe("Outubro 2026");
    expect(formatPeriodOption(october)).toBe("Outubro / 2026");
    expect(formatPeriodSentence(october)).toBe("outubro de 2026");
    expect(formatPeriodShort(october)).toBe("Out/2026");
    expect(formatPeriodSentence({ year: 2026, month: 3 })).toBe("março de 2026");
  });
});
