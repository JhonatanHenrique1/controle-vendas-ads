import { useLayoutEffect, useRef } from "react";
import { EMPTY_VALUE, formatMetricUnits, metricDisplayUnits } from "../domain/format";
import type { MetricId, MetricValue } from "../domain/metrics";
import { animateInteger } from "../ui/numberMotion";

/** Texto acessível e medida finais; somente a camada visual conta entre os dois valores. */
export function AnimatedValue({ id, value }: { id: MetricId; value: MetricValue | null }) {
  const units = value ? metricDisplayUnits(id, value) : null;
  const finalText = units === null ? EMPTY_VALUE : formatMetricUnits(id, units);
  const visual = useRef<HTMLSpanElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  const container = useRef<HTMLSpanElement>(null);
  const current = useRef<{ id: MetricId; units: bigint | null }>({ id, units });
  useLayoutEffect(() => {
    const text = visual.current,
      width = measure.current,
      element = container.current;
    if (!text || !width || !element) return;
    const previous = current.current;
    const finish = () => {
      text.textContent = finalText;
      width.textContent = finalText;
      element.removeAttribute("data-animating");
      current.current = { id, units };
    };
    if (units === null || previous.units === null || previous.id !== id || previous.units === units) {
      finish();
      return;
    }
    const from = previous.units;
    const fromText = formatMetricUnits(id, from);
    width.textContent = fromText.length > finalText.length ? fromText : finalText;
    text.textContent = fromText;
    element.setAttribute("data-animating", "true");
    return animateInteger(
      from,
      units,
      next => {
        current.current = { id, units: next };
        text.textContent = formatMetricUnits(id, next);
      },
      finish,
    );
  }, [id, units, finalText]);
  return (
    <span ref={container} className="animated-value" data-final-value={finalText}>
      <span ref={measure} className="animated-value__measure" aria-hidden="true">
        {finalText}
      </span>
      <span ref={visual} className="animated-value__visual" aria-hidden="true">
        {finalText}
      </span>
      <span className="sr-only">{finalText}</span>
    </span>
  );
}
