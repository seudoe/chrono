import { useMemo, type ReactNode } from 'react';
import type { Directory, PlainDate } from '@chrono/core';
import {
  CounterStrip,
  IconButton,
  MiniCalendar,
  SidebarSection,
  SidebarView,
  Tree,
  visibleRange,
  type CounterKind,
  type MenuEntry,
  type TreeNode,
} from '@chrono/ui-kit';
import type { ItemRow } from '../shared/ipc/index.js';
import {
  createDirectory,
  deleteDirectory,
  deleteItems,
  moveDirectory,
  moveItems,
  patchDirectory,
  renameDirectory,
} from './actions.js';
import { t } from './i18n.js';
import { fallbackColor, nearestColorId } from './time.js';
import {
  useCounters,
  useDirectories,
  useItemRows,
  useSavedViews,
  useVirtualFolders,
} from './queries.js';
import { useUi } from './store.js';
import type { Viewer } from './viewer.js';
import { runExtensionCommand, useExtensionUi } from './extensionUi.js';

const compactDate = (row: ItemRow, zone: string, locale: string): string | undefined => {
  if (row.startMs !== null) {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      timeZone: zone,
    }).format(row.startMs);
  }
  if (row.startDate !== null) {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(Date.parse(`${row.startDate}T00:00:00Z`));
  }
  return undefined;
};

export function buildTree(
  dirs: readonly Directory[],
  rows: readonly ItemRow[],
  viewer: Pick<Viewer, 'zone' | 'locale'>,
): TreeNode[] {
  const itemsBy = new Map<string | null, ItemRow[]>();
  for (const r of rows) {
    const list = itemsBy.get(r.directoryId) ?? [];
    list.push(r);
    itemsBy.set(r.directoryId, list);
  }
  const childrenBy = new Map<string | null, Directory[]>();
  for (const d of dirs) {
    const list = childrenBy.get(d.parentId) ?? [];
    list.push(d);
    childrenBy.set(d.parentId, list);
  }
  const itemNodes = (parent: string | null): TreeNode[] =>
    (itemsBy.get(parent) ?? []).map((r): TreeNode => {
      const date = compactDate(r, viewer.zone, viewer.locale);
      return {
        kind: 'item',
        id: r.id,
        name: r.title,
        type: r.semanticType as never,
        ...(date === undefined ? {} : { date }),
        priority: r.priority as never,
        completed: r.status === 'completed',
        cancelled: r.status === 'cancelled',
      };
    });
  const build = (parent: string | null, depth: number): TreeNode[] => {
    const dirNodes: TreeNode[] = (childrenBy.get(parent) ?? [])
      .slice()
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.name.localeCompare(b.name))
      .map((d) => ({
        kind: 'directory' as const,
        id: d.id,
        name: d.name,
        color: nearestColorId(d.color) ?? fallbackColor(d.id),
        count: (itemsBy.get(d.id) ?? []).length,
        children: depth > 32 ? [] : build(d.id, depth + 1),
      }));
    return [...dirNodes, ...itemNodes(parent)];
  };
  return build(null, 0);
}

const COUNTER_FILTERS: Record<CounterKind, string> = {
  now: 'is:ongoing',
  active: 'is:pending',
  upcoming: 'is:upcoming',
  overdue: 'is:overdue',
  today: 'on:today',
};

export function Explorer({ viewer }: { readonly viewer: Viewer }): ReactNode {
  const dirs = useDirectories().data;
  const rows = useItemRows().data;
  const views = useSavedViews().data;
  const folders = useVirtualFolders().data;
  const ui = useUi();
  const sizing = (
    id: string,
  ): { height: number | undefined; onHeightChange: (h: number | undefined) => void } => ({
    height: ui.sectionHeights[id],
    onHeightChange: (h) => {
      const rest = Object.fromEntries(Object.entries(ui.sectionHeights).filter(([k]) => k !== id));
      ui.set({ sectionHeights: h === undefined ? rest : { ...rest, [id]: h } });
    },
  });
  const checked = ui.checked;
  const checkedIds = useMemo(() => (checked === null ? null : [...checked]), [checked]);
  const allChecked =
    dirs !== undefined && checked !== null && dirs.every((d) => checked.has(String(d.id)));
  const counters = useCounters(allChecked ? null : checkedIds, viewer.zone).data;
  const roots = useMemo(() => buildTree(dirs ?? [], rows ?? [], viewer), [dirs, rows, viewer]);
  const dirById = useMemo(
    () => new Map((dirs ?? []).map((d) => [String(d.id), d] as const)),
    [dirs],
  );

  const range = visibleRange(ui.view, ui.date ?? viewer.today, viewer.weekStart, ui.nDays);

  const extensionMenus = useExtensionUi().menus;

  const menuFor = (ids: readonly string[]): MenuEntry[] => {
    const onlyDir = ids.length === 1 && dirById.has(ids[0] ?? '');
    if (onlyDir) {
      return [
        { id: 'new-item', label: t('explorer.newItemHere'), icon: 'plus' },
        { id: 'new-dir', label: t('explorer.newDirectory'), icon: 'folder' },
        { kind: 'separator', id: 's1' },
        { id: 'rename', label: t('explorer.rename'), icon: 'pencil' },
        { id: 'hide', label: t('explorer.hide'), icon: 'eye-off' },
        { kind: 'separator', id: 's2' },
        { id: 'delete-dir', label: t('explorer.trashAction'), icon: 'trash' },
        ...extensionMenus
          .filter(
            (m) =>
              m.location === 'directory/context' ||
              (m.location === 'extension/mount/context' && m.directoryId === ids[0]),
          )
          .map((m) => ({ id: `ext:${m.extensionId}:${m.command}`, label: m.title })),
      ];
    }
    return [
      { id: 'open', label: t('explorer.open'), icon: 'eye' },
      {
        id: 'delete-items',
        label:
          ids.length > 1
            ? t('explorer.trashMany', { count: ids.length })
            : t('explorer.trashAction'),
        icon: 'trash',
      },
    ];
  };

  const onMenuAction = (action: string, ids: readonly string[]): void => {
    const id = ids[0];
    if (id === undefined) return;
    const [kind, extensionId, command] = action.split(':');
    if (kind === 'ext' && extensionId !== undefined && command !== undefined) {
      runExtensionCommand(extensionId, command, [id]);
      return;
    }
    switch (action) {
      case 'new-dir':
        void createDirectory(id, 'New directory');
        break;
      case 'new-item':
        ui.set({
          creating: { draft: { directoryId: id } },
          secondary: { ...ui.secondary, collapsed: false },
          secondaryTab: 'details',
        });
        break;
      case 'hide':
        void patchDirectory(id, { hidden: true });
        break;
      case 'delete-dir':
        void deleteDirectory(id);
        break;
      case 'delete-items':
        void deleteItems(ids);
        break;
      case 'open':
        ui.select(id);
        break;
      default:
        break;
    }
  };

  if (dirs === undefined || checked === null) {
    return <SidebarView title={t('explorer.title')}>{null}</SidebarView>;
  }

  return (
    <SidebarView
      title={t('explorer.title')}
      actions={
        <>
          <IconButton
            label={t('explorer.newDirectory')}
            icon="folder"
            onPress={() => {
              void createDirectory(null, 'New directory');
            }}
          />
          <IconButton
            label={t('explorer.newItem')}
            icon="plus"
            onPress={() => {
              ui.set({
                creating: { draft: {} },
                secondary: { ...ui.secondary, collapsed: false },
                secondaryTab: 'details',
              });
            }}
          />
        </>
      }
    >
      <SidebarSection title={t('explorer.overview')} {...sizing('overview')}>
        <CounterStrip
          counters={{
            now: counters?.happeningNow ?? 0,
            active: counters?.activeCommitments ?? 0,
            upcoming: counters?.upcomingDeadlines ?? 0,
            overdue: counters?.overdue ?? 0,
            today: counters?.today ?? 0,
          }}
          onSelect={(kind) => {
            ui.set({ activity: 'search', searchView: 'search', searchText: COUNTER_FILTERS[kind] });
          }}
        />
      </SidebarSection>
      <SidebarSection title={t('explorer.directories')} {...sizing('directories')}>
        {/* Dragged taller: the tree fills the section. Otherwise it sizes to its rows. */}
        <div
          style={{
            blockSize:
              ui.sectionHeights.directories !== undefined
                ? '100%'
                : Math.min(420, Math.max(96, 26 * (roots.length + 4))),
          }}
        >
          <Tree
            label={t('explorer.directoriesLabel')}
            roots={roots}
            expanded={ui.expanded}
            onExpandedChange={(next) => {
              ui.set({ expanded: next });
            }}
            selected={ui.explorerSelection}
            onSelectionChange={(next) => {
              ui.set({ explorerSelection: next });
              const only = next.size === 1 ? [...next][0] : undefined;
              if (only !== undefined && !dirById.has(only)) ui.select(only);
            }}
            checked={checked}
            onCheckedChange={(next) => {
              ui.set({ checked: next });
            }}
            onAction={(id) => {
              if (!dirById.has(id)) ui.select(id);
            }}
            onRename={(id, name) => {
              void renameDirectory(id, name);
              return null;
            }}
            canDrop={(ids, target) => dirById.has(target) && !ids.includes(target)}
            onMove={(ids, target) => {
              const dirsMoved = ids.filter((i) => dirById.has(i));
              const itemsMoved = ids.filter((i) => !dirById.has(i));
              for (const d of dirsMoved) void moveDirectory(d, target);
              if (itemsMoved.length > 0) void moveItems(itemsMoved, target);
            }}
            contextMenu={menuFor}
            onMenuAction={onMenuAction}
          />
        </div>
      </SidebarSection>
      <SidebarSection
        title={t('explorer.virtualFolders')}
        defaultExpanded={false}
        {...sizing('folders')}
      >
        <ul style={{ margin: 0, padding: '0 12px', listStyle: 'none', fontSize: 13 }}>
          <li>
            <button
              type="button"
              style={{ all: 'unset', cursor: 'pointer', padding: '4px 0' }}
              onClick={() => {
                ui.set({ activity: 'search', searchView: 'trash' });
              }}
            >
              {t('explorer.trash')}
            </button>
          </li>
          {(folders ?? []).map((f) => (
            <li key={f.id}>
              <button
                type="button"
                style={{ all: 'unset', cursor: 'pointer', padding: '4px 0' }}
                onClick={() => {
                  ui.set({ activity: 'search', searchView: 'search', searchText: f.query });
                }}
              >
                {f.name}
              </button>
            </li>
          ))}
        </ul>
      </SidebarSection>
      <SidebarSection title={t('explorer.savedViews')} defaultExpanded={false} {...sizing('views')}>
        <ul style={{ margin: 0, padding: '0 12px', listStyle: 'none', fontSize: 13 }}>
          {(views ?? []).length === 0 && <li style={{ opacity: 0.7 }}>{t('explorer.noViews')}</li>}
          {(views ?? []).map((v) => (
            <li key={v.id}>
              <button
                type="button"
                style={{ all: 'unset', cursor: 'pointer', padding: '4px 0' }}
                onClick={() => {
                  ui.set({
                    view: v.view,
                    nDays: v.nDays,
                    checked:
                      v.directoryIds === null
                        ? new Set(dirs.map((d) => String(d.id)))
                        : new Set(v.directoryIds),
                  });
                }}
              >
                {v.name}
              </button>
            </li>
          ))}
        </ul>
      </SidebarSection>
      <SidebarSection title={t('explorer.title')} {...sizing('calendar')}>
        <MiniCalendar
          label={t('explorer.miniCalendar')}
          value={ui.date ?? viewer.today}
          onChange={(d: PlainDate) => {
            ui.set({ date: d });
          }}
          highlight={range}
        />
      </SidebarSection>
    </SidebarView>
  );
}
