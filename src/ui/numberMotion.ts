/** Ease-out de Emil Kowalski (.23, 1, .32, 1). Só o progresso usa float. */
export const NUMBER_MOTION_MS = 180;
/** Atraso máximo descontado antes do primeiro quadro (um quadro a 60 Hz). */
const FIRST_FRAME_MS = 1000 / 60;

export function motionProgress(time: number): number {
  if (time <= 0) return 0;
  if (time >= 1) return 1;
  let low = 0,
    high = 1;
  for (let i = 0; i < 16; i++) {
    const u = (low + high) / 2;
    const x = 0.69 * u * (1 - u) ** 2 + 0.96 * u ** 2 * (1 - u) + u ** 3;
    if (x < time) low = u;
    else high = u;
  }
  return 1 - (1 - (low + high) / 2) ** 3;
}

export function interpolateInteger(from: bigint, to: bigint, progress: number): bigint {
  if (progress <= 0) return from;
  if (progress >= 1) return to;
  return from + ((to - from) * BigInt(Math.round(progress * 1_000_000))) / 1_000_000n;
}

type Environment = {
  now: () => number;
  request: (callback: FrameRequestCallback) => number;
  cancel: (id: number) => void;
  allowed: () => boolean;
  subscribe: (changed: () => void) => () => void;
};
type Job = { step: (now: number) => boolean; finish: () => void };

/** Um único quadro para todos os números, sem renderizar a árvore React a cada passo. */
export function createNumberAnimator(environment: Environment) {
  const jobs = new Set<Job>();
  let frame: number | null = null;
  let unsubscribe: (() => void) | null = null;
  const idle = () => {
    if (jobs.size) return;
    if (frame !== null) environment.cancel(frame);
    frame = null;
    unsubscribe?.();
    unsubscribe = null;
  };
  const finishAll = () => {
    for (const job of jobs) job.finish();
    jobs.clear();
    idle();
  };
  const tick = (now: number) => {
    frame = null;
    if (!environment.allowed()) {
      finishAll();
      return;
    }
    for (const job of jobs) if (job.step(now)) jobs.delete(job);
    if (jobs.size) frame = environment.request(tick);
    else idle();
  };
  return (from: bigint, to: bigint, write: (value: bigint) => void, complete: () => void) => {
    if (from === to || !environment.allowed()) {
      write(to);
      complete();
      return () => {};
    }
    const scheduled = environment.now();
    let start: number | null = null;
    let current = from;
    const job: Job = {
      finish: () => {
        write(to);
        complete();
      },
      step: now => {
        start ??= Math.max(scheduled, now - FIRST_FRAME_MS);
        const time = (now - start) / NUMBER_MOTION_MS;
        const next = interpolateInteger(from, to, motionProgress(time));
        if (next !== current) {
          current = next;
          write(next);
        }
        if (time < 1) return false;
        complete();
        return true;
      },
    };
    jobs.add(job);
    unsubscribe ??= environment.subscribe(() => {
      if (!environment.allowed()) finishAll();
    });
    if (frame === null) frame = environment.request(tick);
    return () => {
      jobs.delete(job);
      idle();
    };
  };
}

let sharedAnimator: ReturnType<typeof createNumberAnimator> | undefined;
export function animateInteger(from: bigint, to: bigint, write: (value: bigint) => void, complete: () => void) {
  if (!sharedAnimator) {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    sharedAnimator = createNumberAnimator({
      now: () => performance.now(),
      request: callback => window.requestAnimationFrame(callback),
      cancel: id => window.cancelAnimationFrame(id),
      allowed: () => !preference.matches && document.visibilityState !== "hidden",
      subscribe: changed => {
        preference.addEventListener("change", changed);
        document.addEventListener("visibilitychange", changed);
        return () => {
          preference.removeEventListener("change", changed);
          document.removeEventListener("visibilitychange", changed);
        };
      },
    });
  }
  return sharedAnimator(from, to, write, complete);
}
