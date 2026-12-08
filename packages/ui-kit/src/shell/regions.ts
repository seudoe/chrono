/** `data-region` values that F6 / Shift+F6 cycle through, in visual order (VS Code parts). */
export const SHELL_REGIONS = [
  'title',
  'activity',
  'sidebar',
  'main',
  'secondary',
  'status',
] as const;
export type ShellRegion = (typeof SHELL_REGIONS)[number];

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Move focus to the next (or previous) visible region of the shell. Inside a region, focus goes
 * to the element it last had, else its first focusable element, else the region itself.
 */
export function cycleRegion(
  root: HTMLElement,
  backwards: boolean,
  last: WeakMap<Element, HTMLElement>,
): void {
  const regions = SHELL_REGIONS.flatMap((r) => {
    const el = root.querySelector<HTMLElement>(`[data-region="${r}"]`);
    return el && !el.hidden && el.getClientRects().length > 0 ? [el] : [];
  });
  if (regions.length === 0) return;
  const active = document.activeElement;
  const current = regions.findIndex((r) => active !== null && r.contains(active));
  const step = backwards ? -1 : 1;
  const next = regions[(current + step + regions.length) % regions.length] ?? regions[0];
  if (!next) return;
  const remembered = last.get(next);
  const target =
    (remembered?.isConnected === true && next.contains(remembered) ? remembered : null) ??
    next.querySelector<HTMLElement>(FOCUSABLE) ??
    next;
  target.focus();
}
