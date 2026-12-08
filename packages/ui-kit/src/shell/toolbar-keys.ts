import type { KeyboardEvent } from 'react';

const TEXT_ENTRY =
  'input, textarea, select, [contenteditable="true"], [role="combobox"], [role="textbox"]';

/**
 * Home / End for an APG toolbar (React Aria's toolbar only handles arrows and Tab, and stops
 * keydown propagation, so this runs in the capture phase on a wrapper). Text entry keeps its own
 * Home / End.
 */
export function onToolbarHomeEndCapture(e: KeyboardEvent<HTMLElement>): void {
  if ((e.key !== 'Home' && e.key !== 'End') || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.target instanceof Element && e.target.closest(TEXT_ENTRY)) return;
  const toolbar = e.currentTarget.querySelector('[role="toolbar"]');
  if (!toolbar) return;
  const items = [
    ...toolbar.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [role="button"]:not([aria-disabled="true"])',
    ),
  ];
  const target = e.key === 'Home' ? items[0] : items.at(-1);
  if (!target) return;
  e.preventDefault();
  e.stopPropagation();
  target.focus();
}
