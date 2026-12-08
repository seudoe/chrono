import { type RefObject, useLayoutEffect, useState } from 'react';

/**
 * The rendered block size of a (hidden) probe element, kept current when it changes, e.g. a
 * density or zoom switch. Lets virtualised lists size rows from CSS tokens without measuring
 * every row (which re-renders the list each time rows mount).
 */
export function useMeasuredSize(probe: RefObject<HTMLElement | null>, fallback: number): number {
  const [size, setSize] = useState(fallback);
  useLayoutEffect(() => {
    const el = probe.current;
    if (!el) return;
    const read = (): void => {
      if (el.offsetHeight > 0) setSize(el.offsetHeight);
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [probe]);
  return size;
}
