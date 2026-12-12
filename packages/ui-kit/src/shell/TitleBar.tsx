import type { CSSProperties, ReactNode } from 'react';
import styles from './shell.module.css';

export interface TitleBarProps {
  /** App name / workspace name. */
  readonly leading?: ReactNode;
  /** The central search / command box. */
  readonly center?: ReactNode;
  /**
   * Tabs, taking all the room after `leading` instead of a centred box. The bar then keeps a strip
   * free at the end so the window can still be dragged.
   */
  readonly tabs?: ReactNode;
  readonly trailing?: ReactNode;
  /**
   * Space kept free for the OS window controls, in CSS px, from the desktop shell (prompt 04):
   * macOS traffic lights at the start, the Windows/Linux `titleBarOverlay` at the end.
   */
  readonly insetStart?: number | undefined;
  readonly insetEnd?: number | undefined;
}

/**
 * The window title bar: a drag region whose interactive children stay clickable. There is no
 * menu bar (chat §2); commands live in the palette and context menus.
 */
export function TitleBar({
  leading,
  center,
  tabs,
  trailing,
  insetStart = 0,
  insetEnd = 0,
}: TitleBarProps): ReactNode {
  const style = {
    '--inset-start': `${String(insetStart)}px`,
    '--inset-end': `${String(insetEnd)}px`,
  } as CSSProperties;
  return (
    <div className={styles.titleBar} data-tabbed={tabs !== undefined || undefined} style={style}>
      <div className={styles.titleLeading}>{leading}</div>
      {tabs === undefined ? (
        <div className={styles.titleCenter}>{center}</div>
      ) : (
        <div className={styles.titleTabs}>{tabs}</div>
      )}
      <div className={styles.titleTrailing}>{trailing}</div>
    </div>
  );
}
