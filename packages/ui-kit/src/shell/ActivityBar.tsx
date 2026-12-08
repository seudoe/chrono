import { type DragEvent, type ReactNode, useRef, useState } from 'react';
import { ToggleButton, Toolbar } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { useContextMenu } from '../menus/ContextMenu.js';
import type { MenuEntry } from '../menus/Menu.js';
import { Tooltip } from '../overlays/Tooltip.js';
import styles from './shell.module.css';
import { onToolbarHomeEndCapture } from './toolbar-keys.js';

export interface ActivityItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  /** Count shown as a badge (0 or undefined: none). */
  readonly badge?: number | undefined;
  /** `bottom`: Account and Settings, fixed at the end, not reorderable or hideable. */
  readonly group?: 'top' | 'bottom' | undefined;
}

export interface ActivityBarProps {
  readonly items: readonly ActivityItem[];
  /** Order of the top-group ids (unknown ids are ignored; missing ones go last). */
  readonly order: readonly string[];
  readonly hidden: readonly string[];
  readonly activeId: string | null;
  /** Pressing the active item again is the app's cue to collapse the side bar (VS Code). */
  readonly onActivate: (id: string) => void;
  readonly onOrderChange: (order: readonly string[]) => void;
  readonly onHiddenChange: (hidden: readonly string[]) => void;
}

/** Top-group ids in display order. */
export function orderedTopIds(items: readonly ActivityItem[], order: readonly string[]): string[] {
  const top = items.filter((i) => i.group !== 'bottom').map((i) => i.id);
  const known = order.filter((id) => top.includes(id));
  return [...known, ...top.filter((id) => !known.includes(id))];
}

/** Move `id` one step (`-1` up, `+1` down) or to `toIndex`. */
export function moveId(order: readonly string[], id: string, toIndex: number): string[] {
  const from = order.indexOf(id);
  if (from < 0) return [...order];
  const next = order.filter((x) => x !== id);
  next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, id);
  return next;
}

const DRAG_TYPE = 'application/x-chrono-activity';

/**
 * Vertical view switcher: an APG toolbar (one Tab stop, arrows move, Home/End). Each item has a
 * tooltip and an accessible name with its badge count. Reorder by drag, or with the context menu
 * (right-click, Shift+F10, menu key): Move up / Move down / Hide.
 */
export function ActivityBar({
  items,
  order,
  hidden,
  activeId,
  onActivate,
  onOrderChange,
  onHiddenChange,
}: ActivityBarProps): ReactNode {
  const { t } = useI18n();
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const dragging = useRef<string | null>(null);
  const top = orderedTopIds(items, order);
  const byId = new Map(items.map((i) => [i.id, i]));
  const visibleTop = top.filter((id) => !hidden.includes(id));
  const bottom = items.filter((i) => i.group === 'bottom');

  const showPrefix = 'show:';
  const shownSection: MenuEntry = {
    kind: 'section',
    id: 'views',
    title: t('activity.shownViews'),
    selectionMode: 'multiple',
    selectedKeys: visibleTop.map((x) => showPrefix + x),
    onSelectionChange: (keys) => {
      const shownIds = keys.map((k) => k.slice(showPrefix.length));
      onHiddenChange(top.filter((x) => !shownIds.includes(x)));
    },
    items: top.map((x) => ({ id: showPrefix + x, label: byId.get(x)?.label ?? x })),
  };
  const menuIndex = menuFor === null ? -1 : visibleTop.indexOf(menuFor);
  const entries: MenuEntry[] =
    menuIndex < 0
      ? [shownSection]
      : [
          { id: 'move-up', label: t('activity.moveUp'), isDisabled: menuIndex === 0 },
          {
            id: 'move-down',
            label: t('activity.moveDown'),
            isDisabled: menuIndex === visibleTop.length - 1,
          },
          { id: 'hide', label: t('activity.hide') },
          { kind: 'separator', id: 'sep' },
          shownSection,
        ];

  const runAction = (action: string): void => {
    if (menuFor === null) return;
    if (action === 'move-up' || action === 'move-down') {
      const neighbour = visibleTop[action === 'move-up' ? menuIndex - 1 : menuIndex + 1];
      if (neighbour !== undefined) onOrderChange(moveId(top, menuFor, top.indexOf(neighbour)));
    } else if (action === 'hide') {
      onHiddenChange([...hidden, menuFor]);
    }
  };

  const menuLabel =
    menuFor === null
      ? t('shell.activityBar')
      : t('activity.options', { label: byId.get(menuFor)?.label ?? '' });
  const context = useContextMenu(entries, menuLabel, runAction);

  // The dragged id lives in a ref: drag data is unreadable during dragover in browsers, and the
  // reorder never leaves this window. setData is still needed for the drag to start everywhere.
  const onDragStart = (e: DragEvent, id: string): void => {
    dragging.current = id;
    e.dataTransfer.setData(DRAG_TYPE, id);
    e.dataTransfer.effectAllowed = 'move';
  };
  const onDragOver = (e: DragEvent, id: string): void => {
    if (dragging.current === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropTarget(id);
  };
  const onDrop = (e: DragEvent, id: string): void => {
    const dragged = dragging.current;
    dragging.current = null;
    setDropTarget(null);
    if (dragged === null || dragged === id) return;
    e.preventDefault();
    onOrderChange(moveId(top, dragged, top.indexOf(id)));
  };
  const onDragEnd = (): void => {
    dragging.current = null;
    setDropTarget(null);
  };

  const button = (item: ActivityItem, reorderable: boolean): ReactNode => {
    const name =
      item.badge !== undefined && item.badge > 0
        ? t('activity.badge', { label: item.label, count: item.badge })
        : item.label;
    const toggle = (
      <Tooltip content={item.label} placement="end">
        <ToggleButton
          id={`activity-${item.id}`}
          aria-label={name}
          isSelected={activeId === item.id}
          onChange={() => {
            onActivate(item.id);
          }}
          className={styles.activityItem}
        >
          <Icon name={item.icon} size="lg" />
          {item.badge !== undefined && item.badge > 0 && (
            <span className={styles.badge} aria-hidden>
              {item.badge > 99 ? '99+' : item.badge}
            </span>
          )}
        </ToggleButton>
      </Tooltip>
    );
    if (!reorderable) return <div key={item.id}>{toggle}</div>;
    // React Aria buttons drop `draggable` and drag handlers, so the slot around the button owns
    // drag and drop, and catches the bubbling contextmenu / Shift+F10 before the toolbar does.
    // Drag is the pointer path only: the context menu is the keyboard and single-pointer path.
    return (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- drag source/target; keyboard path is the context menu
      <div
        key={item.id}
        className={styles.activitySlot}
        draggable
        data-drop-target={dropTarget === item.id || undefined}
        onDragStart={(e) => {
          onDragStart(e, item.id);
        }}
        onDragOver={(e) => {
          onDragOver(e, item.id);
        }}
        onDragLeave={() => {
          setDropTarget(null);
        }}
        onDrop={(e) => {
          onDrop(e, item.id);
        }}
        onDragEnd={onDragEnd}
        onContextMenu={(e) => {
          setMenuFor(item.id);
          context.targetProps.onContextMenu(e);
        }}
        onKeyDown={(e) => {
          setMenuFor(item.id);
          context.targetProps.onKeyDown(e);
        }}
      >
        {toggle}
      </div>
    );
  };

  return (
    <>
      {/* Wrapper adds Home/End to React Aria's toolbar (capture phase, see toolbar-keys). */}
      <div className={styles.contents} onKeyDownCapture={onToolbarHomeEndCapture}>
        <Toolbar
          aria-label={t('shell.activityBar')}
          orientation="vertical"
          className={styles.activityBar}
        >
          <div className={styles.activityGroup}>
            {visibleTop.flatMap((id) => {
              const item = byId.get(id);
              return item ? [button(item, true)] : [];
            })}
          </div>
          <div className={styles.activityGroup}>{bottom.map((item) => button(item, false))}</div>
        </Toolbar>
      </div>
      {context.menu}
    </>
  );
}
