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
export type PanelPosition = 'right' | 'bottom';

/** The panel width when it sits on the right, its height when it sits at the bottom. */
export const PANEL_LIMITS: Record<PanelPosition, SidebarLimits> = {
  right: { min: 220, max: 720, defaultSize: 320 },
  bottom: { min: 120, max: 640, defaultSize: 260 },
};

export interface AppShellProps {
  readonly titleBar: ReactNode;
  readonly activityBar?: ReactNode;
  readonly sidebar?: ReactNode;
  /** The panel (title bar and body): beside the main region or under it. */
  readonly panel?: ReactNode;
  readonly statusBar?: ReactNode;
  /** The main region (calendar, dashboard, editors). */
  readonly children: ReactNode;
  readonly sidebarState?: SidebarState | undefined;
  readonly onSidebarStateChange?: ((state: SidebarState) => void) | undefined;
  readonly panelState?: SidebarState | undefined;
  readonly onPanelStateChange?: ((state: SidebarState) => void) | undefined;
  readonly panelPosition?: PanelPosition | undefined;
  readonly sidebarLimits?: SidebarLimits | undefined;
  /** Landmark names; default to the generic "Primary side bar" / "Panel". */
  readonly sidebarLabel?: string | undefined;
  readonly panelLabel?: string | undefined;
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
  panel,
  statusBar,
  children,
  sidebarState = COLLAPSED,
  onSidebarStateChange,
  panelState = COLLAPSED,
  onPanelStateChange,
  panelPosition = 'right',
  sidebarLimits = PRIMARY_SIDEBAR_LIMITS,
  sidebarLabel,
  panelLabel,
  focusMode = false,
  mainLabel,
}: AppShellProps): ReactNode {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const lastFocus = useRef(new WeakMap<Element, HTMLElement>());
  const showSidebar = sidebar !== undefined && !sidebarState.collapsed && !focusMode;
  const showPanel = panel !== undefined && !panelState.collapsed && !focusMode;
  const panelLimits = PANEL_LIMITS[panelPosition];
  const panelPx = showPanel ? `${String(panelState.size)}px` : '0';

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
      data-panel-position={panelPosition}
      // Capture: React Aria widgets (toolbars, menus) stop keydown propagation.
      onKeyDownCapture={onKeyDown}
      onFocus={onFocus}
      style={{
        gridTemplateColumns: [
          'auto',
          showSidebar ? `${String(sidebarState.size)}px` : '0',
          '0',
          'minmax(0, 1fr)',
          ...(panelPosition === 'right' ? ['0', panelPx] : []),
        ].join(' '),
        gridTemplateRows:
          panelPosition === 'right' ? undefined : `auto minmax(0, 1fr) ${panelPx} auto`,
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
          id="kalends-primary-sidebar"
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
            controls="kalends-primary-sidebar"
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
      {showPanel && onPanelStateChange && (
        <div className={styles.split2}>
          <Splitter
            label={t('shell.resizePanel')}
            controls="kalends-panel"
            paneSide="end"
            orientation={panelPosition === 'right' ? 'vertical' : 'horizontal'}
            size={panelState.size}
            min={panelLimits.min}
            max={panelLimits.max}
            defaultSize={panelLimits.defaultSize}
            onSizeChange={(size) => {
              onPanelStateChange({ size, collapsed: false });
            }}
            onCollapsedChange={(collapsed) => {
              onPanelStateChange({ ...panelState, collapsed });
            }}
          />
        </div>
      )}
      {panel !== undefined && (
        <aside
          id="kalends-panel"
          className={styles.panelArea}
          aria-label={panelLabel ?? t('shell.panel')}
          data-region="panel"
          hidden={!showPanel}
        >
          {panel}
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
