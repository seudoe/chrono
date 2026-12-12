/**
 * Glides the sections of a column to their new heights when one opens, closes, arrives or leaves.
 * The sizes themselves come from CSS flex; this only animates from where each section was. A CSS
 * transition cannot: the change is often between a content height and a share of the column.
 */
import { type RefObject, useEffect } from 'react';

const DURATION_MS = 180;
const EASING = 'cubic-bezier(0.2, 0, 0, 1)';

export function useSectionMotion(column: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const body = column.current;
    if (body === null || typeof ResizeObserver === 'undefined') return;
    const heights = new Map<Element, number>();
    const running = new Map<Element, Animation>();
    const sections = (): HTMLElement[] =>
      [...body.children].filter((c): c is HTMLElement => c.hasAttribute('data-section'));
    const sizes = new ResizeObserver((entries) => {
      for (const e of entries) heights.set(e.target, e.target.getBoundingClientRect().height);
    });
    const watch = (): void => {
      for (const s of sections()) sizes.observe(s);
    };

    const glide = (): void => {
      // Stop what is running first, so the new heights are the real ones.
      for (const a of running.values()) a.cancel();
      running.clear();
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const moves = sections().map((el) => ({
        el,
        from: heights.get(el),
        to: el.getBoundingClientRect().height,
      }));
      for (const { el, from, to } of moves) {
        heights.set(el, to);
        if (still || from === undefined || Math.abs(from - to) < 1) continue;
        const frame = (h: number): Keyframe => ({
          flex: `0 0 ${String(h)}px`,
          minHeight: '0px',
          overflow: 'clip',
        });
        running.set(
          el,
          el.animate([frame(from), frame(to)], { duration: DURATION_MS, easing: EASING }),
        );
      }
    };

    // Runs after React has changed the page and before it is painted.
    const changes = new MutationObserver((records) => {
      const ours = records.some((r) =>
        r.type === 'childList' ? r.target === body : (r.target as Element).parentElement === body,
      );
      if (!ours) return;
      watch();
      glide();
    });
    changes.observe(body, { childList: true, subtree: true, attributeFilter: ['data-expanded'] });
    watch();
    return () => {
      changes.disconnect();
      sizes.disconnect();
      for (const a of running.values()) a.cancel();
    };
  }, [column]);
}
