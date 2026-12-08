import { type FocusEvent, type KeyboardEvent, type ReactNode, useRef } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { cycleRegion } from './regions.js';
import { Splitter } from './Splitter.js';
import styles from './shell.module.css';

/** Size and collapse state of a side bar, owned by the app (it persists them). */
export interface SidebarState {
  readonly size: number;
  readonly collapsed: boolean;
}

export interface SidebarLimits {
  readonly min: number;
  readonly max: number;
  readonly defaultSize: number;
}

export const PRIMARY_SIDEBAR_LIMITS: SidebarLimits = { min: 170, max: 640, defaultSize: 260 };
export const SECONDARY_SIDEBAR_LIMITS: SidebarLimits = { min: 220, max: 720, defaultSize: 320 };

export interface AppShellProps {
  readonly titleBar: ReactNode;
  readonly activityBar?: ReactNode;
  readonly sidebar?: ReactNode;
  readonly secondarySidebar?: ReactNode;
  readonly statusBar?: ReactNode;
  /** The main region (calendar, dashboard, editors). */
  readonly children: ReactNode;
  readonly sidebarState?: SidebarState | undefined;
  readonly onSidebarStateChange?: ((state: SidebarState) => void) | undefined;
  readonly secondaryState?: SidebarState | undefined;
  readonly onSecondaryStateChange?: ((state: SidebarState) => void) | undefined;
  readonly sidebarLimits?: SidebarLimits | undefined;
  readonly secondaryLimits?: SidebarLimits | undefined;
  /** Landmark names; default to the generic "Primary side bar" / "Secondary side bar". */
  readonly sidebarLabel?: string | undefined;
  readonly secondaryLabel?: string | undefined;
  /** Focus mode (chat §5.3): only the title bar and the main region stay. */
  readonly focusMode?: boolean | undefined;
  readonly mainLabel?: string | undefined;
}

const COLLAPSED: SidebarState = { size: 0, collapsed: true };

/**
 * The VS Code region grid with its landmarks: banner, navigation, two labelled complementary
 * regions, main and contentinfo. F6 / Shift+F6 move between regions. Layout only: the app owns
 * the content and the persisted sizes.
 */
export function AppShell({
  titleBar,
  activityBar,
  sidebar,
  secondarySidebar,
  statusBar,
  children,
  sidebarState = COLLAPSED,
  onSidebarStateChange,
  secondaryState = COLLAPSED,
  onSecondaryStateChange,
  sidebarLimits = PRIMARY_SIDEBAR_LIMITS,
  secondaryLimits = SECONDARY_SIDEBAR_LIMITS,
  sidebarLabel,
  secondaryLabel,
  focusMode = false,
  mainLabel,
}: AppShellProps): ReactNode {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const lastFocus = useRef(new WeakMap<Element, HTMLElement>());
  const showSidebar = sidebar !== undefined && !sidebarState.collapsed && !focusMode;
  const showSecondary = secondarySidebar !== undefined && !secondaryState.collapsed && !focusMode;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'F6' || e.ctrlKey || e.altKey || e.metaKey || !root.current) return;
    e.preventDefault();
    cycleRegion(root.current, e.shiftKey, lastFocus.current);
  };

  const onFocus = (e: FocusEvent<HTMLDivElement>): void => {
    const region = e.target.closest('[data-region]');
    if (region && e.target !== region) lastFocus.current.set(region, e.target);
  };

  return (
    // The handlers only add F6 region cycling; every region keeps its own keyboard model.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- delegation container
    <div
      ref={root}
      className={styles.shell}
      data-focus-mode={focusMode || undefined}
      // Capture: React Aria widgets (toolbars, menus) stop keydown propagation.
      onKeyDownCapture={onKeyDown}
      onFocus={onFocus}
      style={{
        gridTemplateColumns: [
          'auto',
          showSidebar ? `${String(sidebarState.size)}px` : '0',
          '0',
          'minmax(0, 1fr)',
          '0',
          showSecondary ? `${String(secondaryState.size)}px` : '0',
        ].join(' '),
      }}
    >
      <header className={styles.titleArea} data-region="title">
        {titleBar}
      </header>
      {activityBar !== undefined && (
        <nav
          className={styles.activityArea}
          aria-label={t('shell.activityBar')}
          data-region="activity"
        >
          {activityBar}
        </nav>
      )}
      {sidebar !== undefined && (
        <aside
          id="chrono-primary-sidebar"
          className={styles.sidebarArea}
          aria-label={sidebarLabel ?? t('shell.primarySidebar')}
          data-region="sidebar"
          hidden={!showSidebar}
        >
          {sidebar}
        </aside>
      )}
      {showSidebar && onSidebarStateChange && (
        <div className={styles.split1}>
          <Splitter
            label={t('shell.resizePrimary')}
            controls="chrono-primary-sidebar"
            paneSide="start"
            size={sidebarState.size}
            min={sidebarLimits.min}
            max={sidebarLimits.max}
            defaultSize={sidebarLimits.defaultSize}
            onSizeChange={(size) => {
              onSidebarStateChange({ size, collapsed: false });
            }}
            onCollapsedChange={(collapsed) => {
              onSidebarStateChange({ ...sidebarState, collapsed });
            }}
          />
        </div>
      )}
      <main
        className={styles.mainArea}
        data-region="main"
        tabIndex={-1}
        {...(mainLabel !== undefined && { 'aria-label': mainLabel })}
      >
        {children}
      </main>
      {showSecondary && onSecondaryStateChange && (
        <div className={styles.split2}>
          <Splitter
            label={t('shell.resizeSecondary')}
            controls="chrono-secondary-sidebar"
            paneSide="end"
            size={secondaryState.size}
            min={secondaryLimits.min}
            max={secondaryLimits.max}
            defaultSize={secondaryLimits.defaultSize}
            onSizeChange={(size) => {
              onSecondaryStateChange({ size, collapsed: false });
            }}
            onCollapsedChange={(collapsed) => {
              onSecondaryStateChange({ ...secondaryState, collapsed });
            }}
          />
        </div>
      )}
      {secondarySidebar !== undefined && (
        <aside
          id="chrono-secondary-sidebar"
          className={styles.secondaryArea}
          aria-label={secondaryLabel ?? t('shell.secondarySidebar')}
          data-region="secondary"
          hidden={!showSecondary}
        >
          {secondarySidebar}
        </aside>
      )}
      {statusBar !== undefined && (
        <footer className={styles.statusArea} data-region="status">
          {statusBar}
        </footer>
      )}
    </div>
  );
}
