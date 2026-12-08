import { type ReactNode, useId } from 'react';
import { Toolbar as AriaToolbar } from 'react-aria-components';
import { cx } from '../utils/props.js';
import styles from './shell.module.css';
import { onToolbarHomeEndCapture } from './toolbar-keys.js';

export interface PanelProps {
  readonly title: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}

/** A bordered surface with a titled header (dashboard cards, editor groups). */
export function Panel({ title, actions, children, className }: PanelProps): ReactNode {
  const id = useId();
  return (
    <section className={cx(styles.panel, className)} aria-labelledby={id}>
      <div className={styles.panelHeader}>
        <h2 id={id} className={styles.panelTitle}>
          {title}
        </h2>
        {actions}
      </div>
      <div className={styles.panelBody}>{children}</div>
    </section>
  );
}

export interface SectionProps {
  readonly title: string;
  /** Heading level within the page outline. Default 3. */
  readonly level?: 2 | 3 | 4 | undefined;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}

/** A titled group of content (settings groups, editor sections). */
export function Section({ title, level = 3, children, className }: SectionProps): ReactNode {
  const id = useId();
  const H = `h${String(level)}` as 'h2' | 'h3' | 'h4';
  return (
    <section className={cx(styles.contentSection, className)} aria-labelledby={id}>
      <H id={id} className={styles.contentSectionTitle}>
        {title}
      </H>
      {children}
    </section>
  );
}

export interface ToolbarProps {
  /** Accessible name: "Calendar actions". */
  readonly label: string;
  readonly orientation?: 'horizontal' | 'vertical' | undefined;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}

/** APG toolbar: one Tab stop, arrows move between controls, Home/End jump to the ends. */
export function Toolbar({
  label,
  orientation = 'horizontal',
  children,
  className,
}: ToolbarProps): ReactNode {
  return (
    // Wrapper adds Home/End to React Aria's toolbar (capture phase, see toolbar-keys).

    <div className={styles.contents} onKeyDownCapture={onToolbarHomeEndCapture}>
      <AriaToolbar
        aria-label={label}
        orientation={orientation}
        className={cx(styles.toolbar, className)}
        data-orientation={orientation}
      >
        {children}
      </AriaToolbar>
    </div>
  );
}

export interface ScrollAreaProps {
  /**
   * Accessible name. The area is a focusable region so keyboard users can scroll content that has
   * no focusable children (WCAG 2.1.1, axe `scrollable-region-focusable`).
   */
  readonly label: string;
  readonly children: ReactNode;
  readonly className?: string | undefined;
  readonly maxBlockSize?: string | undefined;
}

/** Native scrolling with themed scrollbars and a stable gutter. */
export function ScrollArea({
  label,
  children,
  className,
  maxBlockSize,
}: ScrollAreaProps): ReactNode {
  return (
    <div
      role="region"
      aria-label={label}
      // A scrollable region must be focusable to be scrolled by keyboard (WCAG 2.1.1).
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focusable scroll region
      tabIndex={0}
      className={cx(styles.scrollArea, className)}
      {...(maxBlockSize !== undefined && { style: { maxBlockSize } })}
    >
      {children}
    </div>
  );
}
