import { useEffect, useState } from "react";
import { calendarDayFromDate, sameCalendarDay, type CalendarDay } from "../domain/period";

/**
 * Data de hoje no relógio do computador, atualizada à meia-noite e quando a janela volta a ficar
 * visível (o temporizador pode atrasar se o computador hibernar). A média do mês em andamento
 * depende disso: conta do dia 1 até ontem.
 */
export function useToday(): CalendarDay {
  const [today, setToday] = useState(() => calendarDayFromDate(new Date()));

  useEffect(() => {
    let timer = 0;
    const refresh = () => {
      const now = calendarDayFromDate(new Date());
      setToday(current => (sameCalendarDay(current, now) ? current : now));
    };
    const scheduleMidnight = () => {
      const now = new Date();
      const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
      timer = window.setTimeout(() => {
        refresh();
        scheduleMidnight();
      }, nextDay.getTime() - now.getTime());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    scheduleMidnight();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return today;
}
