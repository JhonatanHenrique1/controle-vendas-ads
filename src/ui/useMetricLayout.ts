import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { chooseMetricLayout, DEFAULT_METRIC_LAYOUT, sameLayout, type MetricLayout } from "./metricLayout";

/** Deve coincidir com o `column-gap` de `.metric__value-group` no CSS. */
const INLINE_GAP = 8;

/**
 * Mede o painel e seus valores (inclusive depois que a fonte carrega) e devolve o layout.
 * `contentKey` muda quando os textos exibidos mudam.
 */
export function useMetricLayout<T extends HTMLElement>(contentKey: string) {
  const ref = useRef<T>(null);
  const [layout, setLayout] = useState<MetricLayout>(DEFAULT_METRIC_LAYOUT);

  const measure = useCallback(() => {
    const grid = ref.current;
    if (!grid || grid.clientWidth === 0) return;
    const style = getComputedStyle(grid);
    const width = grid.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const columnGap = parseFloat(style.columnGap) || 0;
    const metrics = Array.from(grid.querySelectorAll<HTMLElement>("[data-metric]"), cell => {
      const value = cell.querySelector<HTMLElement>("[data-metric-value]");
      const variation = cell.querySelector<HTMLElement>("[data-variation]");
      const fontSize = value ? parseFloat(getComputedStyle(value).fontSize) : 0;
      return {
        valueEm: value && fontSize > 0 ? value.getBoundingClientRect().width / fontSize : 0,
        variationWidth: variation ? variation.getBoundingClientRect().width : 0,
      };
    });
    const next = chooseMetricLayout({ width, columnGap, inlineGap: INLINE_GAP, metrics });
    setLayout(previous => (sameLayout(previous, next) ? previous : next));
  }, []);

  useLayoutEffect(measure, [measure, contentKey]);

  useEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    let frame = 0;
    // Adia para o próximo quadro: evita o laço de notificações do ResizeObserver.
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(grid);
    grid.querySelectorAll("[data-metric-value], [data-variation]").forEach(element => observer.observe(element));
    void document.fonts?.ready.then(schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [measure, contentKey]);

  return { ref, layout };
}
