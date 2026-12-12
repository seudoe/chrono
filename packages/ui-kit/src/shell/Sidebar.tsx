import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useId,
  useRef,
} from 'react';
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { useContextMenu } from '../menus/ContextMenu.js';
import type { MenuEntry } from '../menus/Menu.js';
import { Tabs } from '../navigation/Tabs.js';
import { cx } from '../utils/props.js';
import { beginDrag, type Dragged, endDrag, useDragged, useDropTarget } from './dnd.js';
import { useSectionMotion } from './sectionMotion.js';
import styles from './shell.module.css';

/**
 * What makes a view movable: its header is dragged, a dropped view lands before it, and its
 * context menu (right-click, Shift+F10) offers the keyboard path (Move to…).
 */
export interface ViewHandle {
  readonly id: string;
  readonly menuLabel: string;
  readonly entries: readonly MenuEntry[];
  readonly onAction: (entryId: string) => void;
  /** A view was dropped on this view's header. */
  readonly onDropBefore: (dragged: Dragged) => void;
}

function useViewHandle(handle: ViewHandle | undefined): {
  readonly props: Record<string, unknown>;
  readonly menu: ReactNode;
} {
  const menu = useContextMenu(handle?.entries ?? [], handle?.menuLabel ?? '', (id) => {
    handle?.onAction(id);
  });
  const drop = useDropTarget(
    (d) => {
      handle?.onDropBefore(d);
    },
    (d) => d.kind === 'view' && d.id !== handle?.id,
  );
  if (handle === undefined) return { props: {}, menu: null };
  return {
    menu: menu.menu,
    props: {
      draggable: true,
      'data-view': handle.id,
      'data-drop-target': drop.over || undefined,
      onDragStart: (e: React.DragEvent) => {
        beginDrag(e, { kind: 'view', id: handle.id });
      },
      onDragEnd: endDrag,
      ...drop.props,
      onContextMenu: menu.targetProps.onContextMenu,
      onKeyDown: menu.targetProps.onKeyDown,
    },
  };
}

export interface ContainerBodyProps {
  readonly containerId: string;
  readonly children: ReactNode;
  /** A view or another whole container was dropped on the body (it joins at the end). */
  readonly onDropInto: (dragged: Dragged) => void;
}

/** The body of a container: the place a dragged view is dropped to join it. */
export function ContainerBody({
  containerId,
  children,
  onDropInto,
}: ContainerBodyProps): ReactNode {
  const dragged = useDragged();
  const column = useRef<HTMLDivElement>(null);
  useSectionMotion(column);
  const drop = useDropTarget(onDropInto, (d) => !(d.kind === 'container' && d.id === containerId));
  return (
    <div
      ref={column}
      className={styles.containerBody}
      data-dragging={dragged?.kind}
      data-drop-target={drop.over || undefined}
      {...drop.props}
    >
      {children}
    </div>
  );
}

export interface SidebarViewProps {
  readonly title: string;
  /** Header actions (IconButtons, a MenuButton). */
  readonly actions?: ReactNode;
  /** A control that stays beside the title. */
  readonly titleExtra?: ReactNode;
  readonly handle?: ViewHandle | undefined;
  readonly children: ReactNode;
}

/** A side-bar view: a header with title and actions, then stacked sections or content. */
export function SidebarView({
  title,
  titleExtra,
  actions,
  handle,
  children,
}: SidebarViewProps): ReactNode {
  const id = useId();
  const grip = useViewHandle(handle);
  return (
    <section className={styles.sidebarView} aria-labelledby={id}>
      {grip.menu}
      {}
      <div
        className={cx(styles.viewHeader, handle !== undefined && styles.viewHandle)}
        {...grip.props}
      >
        <h2 id={id} className={styles.viewTitle}>
          {title}
        </h2>
        {titleExtra}
        {actions}
      </div>
      <div className={styles.viewBody}>{children}</div>
    </section>
  );
}

export interface SidebarSectionProps {
  readonly title: string;
  readonly actions?: ReactNode;
  /** A control that stays beside the title. */
  readonly titleExtra?: ReactNode;
  readonly isExpanded?: boolean | undefined;
  readonly defaultExpanded?: boolean | undefined;
  readonly onExpandedChange?: ((expanded: boolean) => void) | undefined;
  /**
   * Height of the open section's body in px; `undefined` shares the column's free space. Either
   * way the open sections of a column fit its height and give way to each other.
   */
  readonly height?: number | undefined;
  /** Take only the height of the content (counters, a month) instead of a share of the space. */
  readonly fit?: boolean | undefined;
  readonly handle?: ViewHandle | undefined;
  /** Gives the section a resize handle; called with `undefined` to restore the automatic height. */
  readonly onHeightChange?: ((height: number | undefined) => void) | undefined;
  readonly children: ReactNode;
}

const MIN_SECTION = 48;
const MAX_SECTION = 1200;
const clampHeight = (h: number): number =>
  Math.min(MAX_SECTION, Math.max(MIN_SECTION, Math.round(h)));

/**
 * A collapsible section of a side-bar view (VS Code "view": Directories, Saved views…). The
 * header is a disclosure button; its actions show on hover and on keyboard focus.
 */
export function SidebarSection({
  title,
  titleExtra,
  actions,
  isExpanded,
  defaultExpanded = true,
  onExpandedChange,
  height,
  fit = false,
  handle,
  onHeightChange,
  children,
}: SidebarSectionProps): ReactNode {
  const { t } = useI18n();
  const grip = useViewHandle(handle);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; h: number } | null>(null);
  const current = (): number => height ?? panel.current?.offsetHeight ?? MIN_SECTION;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = e.shiftKey ? 32 : 8;
    if (e.key === 'ArrowDown') onHeightChange?.(clampHeight(current() + step));
    else if (e.key === 'ArrowUp') onHeightChange?.(clampHeight(current() - step));
    else if (e.key === 'Home' || e.key === 'Enter') onHeightChange?.(undefined);
    else return;
    e.preventDefault();
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    drag.current = { y: e.clientY, h: current() };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (drag.current) onHeightChange?.(clampHeight(drag.current.h + e.clientY - drag.current.y));
  };
  return (
    <Disclosure
      className={styles.section}
      data-section
      data-fit={fit || undefined}
      data-sized={height !== undefined || undefined}
      {...(height !== undefined && {
        style: { '--section-size': `${String(height)}px` } as CSSProperties,
      })}
      defaultExpanded={defaultExpanded}
      {...(isExpanded !== undefined && { isExpanded })}
      {...(onExpandedChange && { onExpandedChange })}
    >
      {grip.menu}
      {}
      <div
        className={cx(styles.sectionHeader, handle !== undefined && styles.viewHandle)}
        {...grip.props}
      >
        <Heading level={3} style={{ display: 'contents' }}>
          <Button
            slot="trigger"
            className={cx(
              styles.sectionToggle,
              titleExtra !== undefined && styles.sectionToggleShort,
            )}
          >
            <Icon name="chevron-right" size="sm" className={styles.twisty} />
            {title}
          </Button>
        </Heading>
        {titleExtra !== undefined && <div className={styles.sectionExtra}>{titleExtra}</div>}
        {actions !== undefined && (
          <div
            role="group"
            aria-label={t('section.actions', { title })}
            className={styles.sectionActions}
          >
            {actions}
          </div>
        )}
      </div>
      <DisclosurePanel ref={panel} className={styles.sectionPanel}>
        {children}
      </DisclosurePanel>
      {onHeightChange !== undefined && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- APG window splitter
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('section.resize', { title })}
          aria-valuenow={height}
          aria-valuemin={MIN_SECTION}
          aria-valuemax={MAX_SECTION}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- APG window splitter
          tabIndex={0}
          className={styles.sectionGrip}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => {
            drag.current = null;
          }}
          onDoubleClick={() => {
            onHeightChange(undefined);
          }}
        />
      )}
    </Disclosure>
  );
}

export interface SidebarTab {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName | undefined;
  readonly content: ReactNode;
}

export interface SidebarTabsProps {
  /** Accessible name of the tab list. */
  readonly label: string;
  readonly tabs: readonly SidebarTab[];
  readonly selectedId?: string | undefined;
  readonly onSelectionChange?: ((id: string) => void) | undefined;
  readonly className?: string | undefined;
}

/** Tabs of the secondary side bar (decision H1: Details | Assistant). APG tabs, automatic activation. */
export function SidebarTabs({
  label,
  tabs,
  selectedId,
  onSelectionChange,
  className,
}: SidebarTabsProps): ReactNode {
  return (
    <Tabs
      label={label}
      tabs={tabs}
      selectedId={selectedId}
      onSelectionChange={onSelectionChange}
      className={cx(styles.sidebarTabs, className)}
    />
  );
}
