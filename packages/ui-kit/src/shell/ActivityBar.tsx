import { type ReactNode, useState } from 'react';
import { ToggleButton, Toolbar } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { useContextMenu } from '../menus/ContextMenu.js';
import type { MenuEntry } from '../menus/Menu.js';
import { Tooltip } from '../overlays/Tooltip.js';
import {
  beginDrag,
  type Dragged,
  type DropZone,
  endDrag,
  useDragged,
  useDropTarget,
} from './dnd.js';
import { MaskIcon } from './MaskIcon.js';
import styles from './shell.module.css';
import { onToolbarHomeEndCapture } from './toolbar-keys.js';

/** One container in the activity bar: it shows the icon of its top view. */
export interface ActivityItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName | undefined;
  /** An SVG address, for an extension's own icon; wins over `icon`. */
  readonly iconUrl?: string | undefined;
  /** Count shown as a badge (0 or undefined: none). */
  readonly badge?: number | undefined;
  /** `bottom`: Settings, fixed at the end, not movable and not a drop target. */
  readonly group?: 'top' | 'bottom' | undefined;
}

/** Where a drop landed: onto a container's icon, or between/after icons (a new container). */
export type ActivityDrop = { readonly container: string } | { readonly index: number };

export interface ActivityBarProps {
  /** The containers, in display order. */
  readonly items: readonly ActivityItem[];
  readonly activeId: string | null;
  /** Pressing the active item again is the app's cue to collapse the side bar (VS Code). */
  readonly onActivate: (id: string) => void;
  /** A view or a whole container was dropped (the app changes the layout). */
  readonly onDropOn: (dragged: Dragged, target: ActivityDrop) => void;
  /** Move one step up (`-1`) or down (`1`): the keyboard path of reordering. */
  readonly onNudge: (id: string, by: -1 | 1) => void;
  /** Move the container to the panel (the keyboard path of dragging it there). */
  readonly onMoveToPanel?: ((id: string) => void) | undefined;
}

function ActivityGlyph({ item }: { readonly item: ActivityItem }): ReactNode {
  if (item.iconUrl !== undefined) return <MaskIcon url={item.iconUrl} />;
  return <Icon name={item.icon ?? 'puzzle'} size="lg" />;
}

/**
 * Vertical container switcher: an APG toolbar (one Tab stop, arrows move, Home/End). Each item has
 * a tooltip and an accessible name with its badge count. Drag an icon to the edge of another to reorder, or
 * onto its middle to join them; drop a view on an icon to join that container, or on the empty part to make a new one. The context menu
 * (right-click, Shift+F10, menu key) is the keyboard path: Move up / Move down / Move to panel.
 */
export function ActivityBar({
  items,
  activeId,
  onActivate,
  onDropOn,
  onNudge,
  onMoveToPanel,
}: ActivityBarProps): ReactNode {
  const { t } = useI18n();
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const dragged = useDragged();
  const top = items.filter((i) => i.group !== 'bottom');
  const bottom = items.filter((i) => i.group === 'bottom');
  const menuIndex = menuFor === null ? -1 : top.findIndex((i) => i.id === menuFor);

  const entries: MenuEntry[] = [
    { id: 'move-up', label: t('activity.moveUp'), isDisabled: menuIndex <= 0 },
    {
      id: 'move-down',
      label: t('activity.moveDown'),
      isDisabled: menuIndex < 0 || menuIndex === top.length - 1,
    },
    ...(onMoveToPanel ? [{ id: 'to-panel', label: t('activity.moveToPanel') }] : []),
  ];
  const runAction = (action: string): void => {
    if (menuFor === null) return;
    if (action === 'move-up') onNudge(menuFor, -1);
    else if (action === 'move-down') onNudge(menuFor, 1);
    else if (action === 'to-panel') onMoveToPanel?.(menuFor);
  };
  const menuLabel =
    menuFor === null
      ? t('shell.activityBar')
      : t('activity.options', { label: items.find((i) => i.id === menuFor)?.label ?? '' });
  const context = useContextMenu(entries, menuLabel, runAction);

  const rest = useDropTarget((d) => {
    onDropOn(d, { index: top.length });
  });

  return (
    <>
      {/* Wrapper adds Home/End to React Aria's toolbar (capture phase, see toolbar-keys). */}
      <div className={styles.contents} onKeyDownCapture={onToolbarHomeEndCapture}>
        <Toolbar
          aria-label={t('shell.activityBar')}
          orientation="vertical"
          className={styles.activityBar}
          data-dragging={dragged?.kind}
        >
          <div className={styles.activityGroup}>
            {top.map((item, index) => (
              <ActivitySlot
                key={item.id}
                item={item}
                active={activeId === item.id}
                onActivate={onActivate}
                onDropOn={(d, zone) => {
                  // Into the icon joins its container; a container dropped on an edge moves there.
                  onDropOn(
                    d,
                    zone === 'join'
                      ? { container: item.id }
                      : { index: zone === 'after' ? index + 1 : index },
                  );
                }}
                onMenuFor={setMenuFor}
                context={context.targetProps}
              />
            ))}
          </div>
          {/* The empty part: a view dropped here becomes a container of its own. */}
          <div
            className={styles.activityRest}
            data-drop-target={rest.over || undefined}
            {...rest.props}
          />
          <div className={styles.activityGroup}>
            {bottom.map((item) => (
              <div key={item.id}>
                <ActivityButton item={item} active={activeId === item.id} onActivate={onActivate} />
              </div>
            ))}
          </div>
        </Toolbar>
      </div>
      {context.menu}
    </>
  );
}

function ActivityButton({
  item,
  active,
  onActivate,
}: {
  readonly item: ActivityItem;
  readonly active: boolean;
  readonly onActivate: (id: string) => void;
}): ReactNode {
  const { t } = useI18n();
  const name =
    item.badge !== undefined && item.badge > 0
      ? t('activity.badge', { label: item.label, count: item.badge })
      : item.label;
  return (
    <Tooltip content={item.label} placement="end">
      <ToggleButton
        id={`activity-${item.id}`}
        aria-label={name}
        isSelected={active}
        onChange={() => {
          onActivate(item.id);
        }}
        className={styles.activityItem}
      >
        <ActivityGlyph item={item} />
        {item.badge !== undefined && item.badge > 0 && (
          <span className={styles.badge} aria-hidden>
            {item.badge > 99 ? '99+' : item.badge}
          </span>
        )}
      </ToggleButton>
    </Tooltip>
  );
}

function ActivitySlot({
  item,
  active,
  onActivate,
  onDropOn,
  onMenuFor,
  context,
}: {
  readonly item: ActivityItem;
  readonly active: boolean;
  readonly onActivate: (id: string) => void;
  readonly onDropOn: (dragged: Dragged, zone: DropZone) => void;
  readonly onMenuFor: (id: string) => void;
  readonly context: ReturnType<typeof useContextMenu>['targetProps'];
}): ReactNode {
  // A container never lands on itself.
  const drop = useDropTarget(onDropOn, (d) => !(d.kind === 'container' && d.id === item.id), 'y');
  // React Aria buttons drop `draggable` and drag handlers, so the slot around the button owns
  // drag and drop, and catches the bubbling contextmenu / Shift+F10 before the toolbar does.
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- drag source/target; keyboard path is the context menu
    <div
      className={styles.activitySlot}
      draggable
      data-container={item.id}
      data-drop-target={drop.zone}
      onDragStart={(e) => {
        beginDrag(e, { kind: 'container', id: item.id });
      }}
      onDragEnd={endDrag}
      {...drop.props}
      onContextMenu={(e) => {
        onMenuFor(item.id);
        context.onContextMenu(e);
      }}
      onKeyDown={(e) => {
        onMenuFor(item.id);
        context.onKeyDown(e);
      }}
    >
      <ActivityButton item={item} active={active} onActivate={onActivate} />
    </div>
  );
}
