import { useRef, useState } from "react";

type Handlers = Record<string, (...args: never[]) => unknown>;

/** Funções que nunca mudam e sempre chamam a versão atual: componentes memorizados não são redesenhados. */
export function useStableHandlers<T extends Handlers>(handlers: T): T {
  const latest = useRef(handlers);
  latest.current = handlers;
  const [stable] = useState(
    () =>
      Object.fromEntries(
        Object.keys(handlers).map(name => [name, (...args: never[]) => latest.current[name]!(...args)]),
      ) as T,
  );
  return stable;
}
