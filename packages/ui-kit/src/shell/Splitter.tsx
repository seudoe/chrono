import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef } from 'react';
import { cx } from '../utils/props.js';
import styles from './shell.module.css';

/** Keyboard step sizes (prompt 03 §3). */
export const SPLITTER_STEP = 8;
export const SPLITTER_LARGE_STEP = 32;

export interface SplitterProps {
  /** Accessible name: "Resize sidebar". */
  readonly label: string;
  /** Id of the pane this splitter sizes (`aria-controls`). */
  readonly controls: string;
  /** Current size of the controlled pane in CSS px. */
  readonly size: number;
  readonly min: number;
  readonly max: number;
  /** Size restored by double-click. */
  readonly defaultSize: number;
  readonly onSizeChange: (size: number) => void;
  readonly collapsed?: boolean | undefined;
  readonly onCollapsedChange?: ((collapsed: boolean) => void) | undefined;
  /**
   * Which side of the splitter the controlled pane is on, in reading order. `start`: dragging
   * towards the end grows it (a left sidebar in LTR).
   */
  readonly paneSide: 'start' | 'end';
  readonly orientation?: 'vertical' | 'horizontal' | undefined;
  readonly className?: string | undefined;
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/**
 * APG window splitter (`role="separator"`, focusable): drag with the pointer, or use arrows (±8px),
 * Shift+arrows (±32px), Home (collapse), End (expand to max), Enter (toggle collapse).
 * Double-click restores the default size. Directions follow the reading direction (RTL-aware).
 */
export function Splitter({
  label,
  controls,
  size,
  min,
  max,
  defaultSize,
  onSizeChange,
  collapsed = false,
  onCollapsedChange,
  paneSide,
  orientation = 'vertical',
  className,
}: SplitterProps): ReactNode {
  const drag = useRef<{ start: number; size: number; sign: number } | null>(null);
  const value = collapsed ? 0 : size;

  /** +1 when moving towards the inline/block end grows the pane. */
  const growSign = (el: Element): number => {
    const rtl = orientation === 'vertical' && getComputedStyle(el).direction === 'rtl';
    const towardsEndGrows = paneSide === 'start';
    return (towardsEndGrows ? 1 : -1) * (rtl ? -1 : 1);
  };

  const setSize = (next: number): void => {
    if (collapsed) onCollapsedChange?.(false);
    onSizeChange(clamp(Math.round(next), min, max));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = e.shiftKey ? SPLITTER_LARGE_STEP : SPLITTER_STEP;
    const sign = growSign(e.currentTarget);
    const [less, more] =
      orientation === 'vertical' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    let handled = true;
    if (e.key === more) setSize(value + sign * step);
    else if (e.key === less) setSize(value - sign * step);
    else if (e.key === 'Home') {
      if (onCollapsedChange) onCollapsedChange(true);
      else onSizeChange(min);
    } else if (e.key === 'End') setSize(max);
    else if (e.key === 'Enter' && onCollapsedChange) onCollapsedChange(!collapsed);
    else handled = false;
    if (handled) e.preventDefault();
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      start: orientation === 'vertical' ? e.clientX : e.clientY,
      size: value,
      sign: growSign(e.currentTarget),
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d) return;
    const pos = orientation === 'vertical' ? e.clientX : e.clientY;
    setSize(d.size + d.sign * (pos - d.start));
  };

  const endDrag = (): void => {
    drag.current = null;
  };

  return (
    // APG window splitter: a focusable separator is an interactive widget (it has a value).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- APG window splitter
    <div
      role="separator"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- APG window splitter
      tabIndex={0}
      aria-label={label}
      aria-controls={controls}
      aria-orientation={orientation}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      className={cx(styles.splitter, className)}
      data-orientation={orientation}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => {
        if (collapsed) onCollapsedChange?.(false);
        onSizeChange(defaultSize);
      }}
    />
  );
}
