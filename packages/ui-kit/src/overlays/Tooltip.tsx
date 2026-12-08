import type { ReactElement, ReactNode } from 'react';
import { OverlayArrow, Tooltip as AriaTooltip, TooltipTrigger } from 'react-aria-components';
import styles from './overlays.module.css';

export interface TooltipProps {
  /** Supplementary text. Never the only place for essential information (UI-guide §16, §31). */
  readonly content: ReactNode;
  /** A focusable React Aria element (Button, ToggleButton, Link…) or `Focusable`. */
  readonly children: ReactElement;
  readonly placement?: 'top' | 'bottom' | 'start' | 'end' | undefined;
  /** Delay before showing on hover, in ms (focus shows immediately). */
  readonly delay?: number | undefined;
}

/** Hover/focus tooltip; Esc hides it; it never takes focus. */
export function Tooltip({
  content,
  children,
  placement = 'bottom',
  delay = 600,
}: TooltipProps): ReactNode {
  return (
    <TooltipTrigger delay={delay} closeDelay={150}>
      {children}
      <AriaTooltip placement={placement} offset={6} className={styles.tooltip}>
        <OverlayArrow className={styles.arrow}>
          <svg width={8} height={8} viewBox="0 0 8 8" aria-hidden>
            <path d="M0 0 L4 4 L8 0" />
          </svg>
        </OverlayArrow>
        {content}
      </AriaTooltip>
    </TooltipTrigger>
  );
}
