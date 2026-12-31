import { describe, expect, it, vi } from "vitest";
import {
  animateInteger,
  createNumberAnimator,
  interpolateInteger,
  motionProgress,
  NUMBER_MOTION_MS,
} from "./numberMotion";

function clock() {
  let now = 0,
    id = 0,
    allowed = true;
  const frames = new Map<number, FrameRequestCallback>();
  const listeners = new Set<() => void>();
  const animate = createNumberAnimator({
    now: () => now,
    request: cb => {
      frames.set(++id, cb);
      return id;
    },
    cancel: n => {
      frames.delete(n);
    },
    allowed: () => allowed,
    subscribe: cb => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  });
  return {
    animate,
    frames,
    listeners,
    advance(ms: number) {
      now += ms;
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach(cb => cb(now));
    },
    disable() {
      allowed = false;
      listeners.forEach(cb => cb());
    },
  };
}
describe("contagem curta e exata", () => {
  it("cresce e diminui sem ultrapassar o destino, inclusive acima do limite de Number", () => {
    const huge = 900719925474099399999n;
    for (const [from, to] of [
      [0n, 100n],
      [100n, 0n],
      [huge, huge + 100000n],
      [-100n, 100n],
    ] as const) {
      let previous: bigint = from;
      for (let t = 0; t <= 100; t++) {
        const next = interpolateInteger(from!, to!, motionProgress(t / 100));
        expect(to! > from! ? next >= previous && next <= to! : next <= previous && next >= to!).toBe(true);
        previous = next;
      }
      expect(previous).toBe(to);
    }
  });
  it("compartilha um quadro e remove quadro e listeners ao terminar", () => {
    const c = clock(),
      values: bigint[] = [];
    let completed = 0;
    c.animate(
      0n,
      10000n,
      n => values.push(n),
      () => completed++,
    );
    c.animate(
      100n,
      200n,
      () => {},
      () => completed++,
    );
    expect(c.frames.size).toBe(1);
    expect(c.listeners.size).toBe(1);
    c.advance(60);
    expect(values[0]).toBeGreaterThan(0n);
    expect(values[0]).toBeLessThan(10000n);
    c.advance(NUMBER_MOTION_MS);
    expect(values.at(-1)).toBe(10000n);
    expect(completed).toBe(2);
    expect(c.frames.size).toBe(0);
    expect(c.listeners.size).toBe(0);
  });
  it("interrupção parte do valor atual e não recebe quadros antigos", () => {
    const c = clock();
    let value = 0n;
    const stop = c.animate(
      0n,
      10000n,
      n => {
        value = n;
      },
      () => {},
    );
    c.advance(50);
    const interrupted = value;
    stop();
    c.animate(
      interrupted,
      1n,
      n => {
        value = n;
      },
      () => {},
    );
    c.advance(40);
    expect(value).toBeLessThan(interrupted);
    c.advance(300);
    expect(value).toBe(1n);
  });
  it("janela oculta ou redução de movimento conclui sem continuar consumindo quadros", () => {
    const c = clock();
    let value = 0n,
      completed = false;
    c.animate(
      0n,
      999n,
      n => {
        value = n;
      },
      () => {
        completed = true;
      },
    );
    c.disable();
    expect(value).toBe(999n);
    expect(completed).toBe(true);
    expect(c.frames.size).toBe(0);
    c.animate(
      999n,
      0n,
      n => {
        value = n;
      },
      () => {},
    );
    expect(value).toBe(0n);
    expect(c.frames.size).toBe(0);
  });
  it("primeiro quadro atrasado (troca pesada) ainda mostra a contagem até o fim", () => {
    const c = clock();
    const values: bigint[] = [];
    c.animate(
      0n,
      10000n,
      n => values.push(n),
      () => {},
    );
    c.advance(700);
    expect(values.at(-1)!).toBeGreaterThan(0n);
    expect(values.at(-1)!).toBeLessThan(10000n);
    c.advance(100);
    expect(values.at(-1)!).toBeLessThan(10000n);
    c.advance(200);
    expect(values.at(-1)).toBe(10000n);
  });
  it("cancelar um componente não deixa trabalho pendente", () => {
    const c = clock();
    let called = false;
    c.animate(
      0n,
      99n,
      () => {
        called = true;
      },
      () => {},
    )();
    c.advance(1000);
    expect(called).toBe(false);
    expect(c.frames.size).toBe(0);
    expect(c.listeners.size).toBe(0);
  });

  it("agenda e cancela quadros com o receptor exigido pelo navegador", () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextId = 0;
    const browser = {
      requestAnimationFrame(this: unknown, callback: FrameRequestCallback) {
        if (this !== browser) throw new TypeError("Illegal invocation");
        frames.set(++nextId, callback);
        return nextId;
      },
      cancelAnimationFrame(this: unknown, id: number) {
        if (this !== browser) throw new TypeError("Illegal invocation");
        frames.delete(id);
      },
    };
    vi.stubGlobal("window", browser);
    vi.stubGlobal("requestAnimationFrame", browser.requestAnimationFrame);
    vi.stubGlobal("cancelAnimationFrame", browser.cancelAnimationFrame);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener() {}, removeEventListener() {} });
    try {
      const complete = vi.fn();
      const write = vi.fn();
      const cancel = animateInteger(0n, 10n, write, complete);
      expect(frames.size).toBe(1);
      cancel();
      expect(frames.size).toBe(0);
      expect(complete).not.toHaveBeenCalled();

      animateInteger(0n, 20n, write, complete);
      const callback = [...frames.values()][0]!;
      frames.clear();
      const late = performance.now() + NUMBER_MOTION_MS;
      callback(late); // quadro atrasado conta como início, não como fim
      expect(complete).not.toHaveBeenCalled();
      const next = [...frames.values()][0]!;
      frames.clear();
      next(late + NUMBER_MOTION_MS);
      expect(write).toHaveBeenLastCalledWith(20n);
      expect(complete).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
