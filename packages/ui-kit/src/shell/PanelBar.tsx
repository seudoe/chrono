import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { IconButton } from '../forms/Button.js';
import { useContextMenu } from '../menus/ContextMenu.js';
import type { MenuEntry } from '../menus/Menu.js';
import {
  beginDrag,
  type Dragged,
  type DropZone,
  endDrag,
  useDragged,
  useDropTarget,
} from './dnd.js';
import styles from './shell.module.css';

/** One container of the panel: the title bar shows the title of its top view. */
export interface PanelTab {
  readonly id: string;
  readonly title: string;
}

export interface PanelBarProps {
  readonly tabs: readonly PanelTab[];
  readonly activeId: string | null;
  readonly onSelect: (id: string) => void;
  /** Something was dropped into a tab (join it), on its edge or on the empty part (move there). */
  readonly onDropOn: (dragged: Dragged, target: { container: string } | { index: number }) => void;
  readonly onNudge: (id: string, by: -1 | 1) => void;
  readonly onMoveToSidebar: (id: string) => void;
  /** Where the panel sits now; the button moves it to the other place. */
  readonly position: 'right' | 'bottom';
  readonly onTogglePosition: () => void;
  /** The X: hides the whole panel, title bar included. */
  readonly onClose: () => void;
}

function PanelTabButton({
  tab,
  active,
  focusable,
  onSelect,
  onDropOn,
  onMenuFor,
  context,
}: {
  readonly tab: PanelTab;
  readonly active: boolean;
  readonly focusable: boolean;
  readonly onSelect: (id: string) => void;
  readonly onDropOn: (d: Dragged, zone: DropZone) => void;
  readonly onMenuFor: (id: string) => void;
  readonly context: ReturnType<typeof useContextMenu>['targetProps'];
}): ReactNode {
  const drop = useDropTarget(onDropOn, (d) => !(d.kind === 'container' && d.id === tab.id), 'x');
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- drag source/target; keyboard path is the context menu
    <span
      className={styles.panelTabSlot}
      draggable
      data-container={tab.id}
      data-drop-target={drop.zone}
      onDragStart={(e) => {
        beginDrag(e, { kind: 'container', id: tab.id });
      }}
      onDragEnd={endDrag}
      {...drop.props}
      onContextMenu={(e) => {
        onMenuFor(tab.id);
        context.onContextMenu(e);
      }}
      onKeyDown={(e) => {
        onMenuFor(tab.id);
        context.onKeyDown(e);
      }}
    >
      <button
        type="button"
        role="tab"
        id={`panel-tab-${tab.id}`}
        aria-selected={active}
        tabIndex={focusable ? 0 : -1}
        className={styles.panelTab}
        onClick={() => {
          onSelect(tab.id);
        }}
      >
        {tab.title}
      </button>
    </span>
  );
}

/**
 * The panel's title bar: one tab per container, titled with its top view (VS Code shows the title
 * where the sidebar shows an icon), then "move to the other side" and the X. Tabs are draggable
 * and accept dropped views; the context menu is the keyboard path.
 */
export function PanelBar({
  tabs,
  activeId,
  onSelect,
  onDropOn,
  onNudge,
  onMoveToSidebar,
  position,
  onTogglePosition,
  onClose,
}: PanelBarProps): ReactNode {
  const { t } = useI18n();
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const dragged = useDragged();
  const index = menuFor === null ? -1 : tabs.findIndex((x) => x.id === menuFor);
  const entries: MenuEntry[] = [
    { id: 'move-up', label: t('panel.moveLeft'), isDisabled: index <= 0 },
    {
      id: 'move-down',
      label: t('panel.moveRight'),
      isDisabled: index < 0 || index === tabs.length - 1,
    },
    { id: 'to-sidebar', label: t('panel.moveToSidebar') },
  ];
  const context = useContextMenu(entries, t('panel.tabOptions'), (action) => {
    if (menuFor === null) return;
    if (action === 'move-up') onNudge(menuFor, -1);
    else if (action === 'move-down') onNudge(menuFor, 1);
    else onMoveToSidebar(menuFor);
  });
  const rest = useDropTarget((d) => {
    onDropOn(d, { index: tabs.length });
  });
  const active = tabs.find((x) => x.id === activeId)?.id ?? tabs[0]?.id;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const at = tabs.findIndex((x) => x.id === active);
    const to =
      e.key === 'ArrowRight'
        ? at + 1
        : e.key === 'ArrowLeft'
          ? at - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? tabs.length - 1
              : -1;
    const next = tabs[(to + tabs.length) % tabs.length];
    if (to < 0 && e.key !== 'ArrowLeft') return;
    if (!next) return;
    e.preventDefault();
    onSelect(next.id);
    e.currentTarget.querySelector<HTMLElement>(`#panel-tab-${CSS.escape(next.id)}`)?.focus();
  };

  return (
    <div className={styles.panelBar} data-dragging={dragged?.kind}>
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- its tabs are the focusable parts (roving tabindex) */}
      <div
        role="tablist"
        aria-label={t('panel.tabs')}
        className={styles.panelTabs}
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab) => (
          <PanelTabButton
            key={tab.id}
            tab={tab}
            active={tab.id === active}
            focusable={tab.id === active}
            onSelect={onSelect}
            onDropOn={(d, zone) => {
              const at = tabs.indexOf(tab);
              onDropOn(
                d,
                zone === 'join' ? { container: tab.id } : { index: zone === 'after' ? at + 1 : at },
              );
            }}
            onMenuFor={setMenuFor}
            context={context.targetProps}
          />
        ))}
        <div
          className={styles.panelRest}
          data-drop-target={rest.over || undefined}
          {...rest.props}
        />
      </div>
      <div className={styles.panelActions}>
        <IconButton
          icon={position === 'right' ? 'panel-bottom' : 'panel-right'}
          label={position === 'right' ? t('panel.toBottom') : t('panel.toRight')}
          onPress={onTogglePosition}
        />
        <IconButton icon="x" label={t('panel.close')} onPress={onClose} />
      </div>
      {context.menu}
    </div>
  );
}
