import { useSyncExternalStore } from 'react';

const MINUTE = 60_000;
const listeners = new Set<() => void>();
let current = Date.now();
let timer: ReturnType<typeof setTimeout> | undefined;

function tick(): void {
  current = Date.now();
  for (const l of listeners) l();
  timer = setTimeout(tick, MINUTE - (current % MINUTE));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === undefined) {
    current = Date.now();
    timer = setTimeout(tick, MINUTE - (current % MINUTE));
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
}

const read = (): number => current;

/** The current time, updated on each minute boundary (one shared timer); `fixed` overrides it. */
export function useNow(fixed?: number): number {
  const live = useSyncExternalStore(subscribe, read, read);
  return fixed ?? live;
}
