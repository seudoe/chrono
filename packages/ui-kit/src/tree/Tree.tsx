import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import {
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { useContextMenu } from '../menus/ContextMenu.js';
import type { MenuEntry } from '../menus/Menu.js';
import { useAppearance } from '../theme/KalendsProvider.js';
import { SHADE_PERCENT } from '../calendar/model.js';
import { ITEM_COLOR_HEX } from '../tokens/tokens.generated.js';
import { cx } from '../utils/props.js';
import {
  flattenTree,
  indexTree,
  isWithin,
  rangeIds,
  type TreeNode,
  type TreeRow,
  type TreeRowAction,
  hiddenItemIds,
  toggleItem,
  toggleVisibility,
  typeaheadIndex,
  visibilityStates,
} from './model.js';
import styles from './tree.module.css';
import { type TreeRowHandlers, TreeRowView } from './TreeRow.js';
import { useMeasuredSize } from '../utils/useMeasuredSize.js';

export interface TreeCreating {
  readonly parentId: string | null;
  /** Returns why the name is refused, or null when it was accepted. */
  readonly onCommit: (name: string) => string | null;
  readonly onCancel: () => void;
}

/** The row that holds the name field of a directory not made yet. */
const NEW_ID = 'kalends:new-directory';

/** The roots with that row first among the directories of its parent. */
function withNewRow(roots: readonly TreeNode[], parentId: string | null): readonly TreeNode[] {
  const row: TreeNode = { kind: 'directory', id: NEW_ID, name: '', children: [] };
  if (parentId === null) return [row, ...roots];
  return roots.map((n) =>
    n.kind !== 'directory'
      ? n
      : {
          ...n,
          children: n.id === parentId ? [row, ...n.children] : withNewRow(n.children, parentId),
        },
  );
}

export interface TreeProps {
  /** Accessible name of the tree ("Directories"). */
  readonly label: string;
  readonly roots: readonly TreeNode[];
  readonly expanded: ReadonlySet<string>;
  readonly onExpandedChange: (next: ReadonlySet<string>) => void;
  readonly selected: ReadonlySet<string>;
  readonly onSelectionChange: (next: ReadonlySet<string>) => void;
  /** Individually checked directory ids (visibility, G-Q9). */
  readonly checked: ReadonlySet<string>;
  readonly onCheckedChange: (next: ReadonlySet<string>) => void;
  /** Items to check or uncheck (rows with `visible` set), after a press on any checkbox. */
  readonly onItemsVisibleChange?: ((ids: readonly string[], visible: boolean) => void) | undefined;
  /** Enter or double-click on a row (open an item, reveal a directory). */
  readonly onAction?: ((id: string) => void) | undefined;
  /**
   * Validate and apply an inline rename (F2). Return the message to show when the name is refused
   * (from `core/tree` codes, already translated), or null when accepted.
   */
  readonly onRename?: ((id: string, name: string) => string | null) | undefined;
  /**
   * A directory being made: a name field shows under `parentId` (null is the top level), which the
   * caller keeps expanded. Enter or leaving the field commits; Escape or no name cancels.
   */
  readonly creating?: TreeCreating | undefined;
  /** Extra drop rules beyond "not into itself" and "not into a read-only directory". */
  readonly canDrop?: ((ids: readonly string[], targetId: string) => boolean) | undefined;
  /**
   * Drag and drop result; a null target is the top level. The keyboard path is a "Move to…"
   * command in `contextMenu`.
   */
  readonly onMove?: ((ids: readonly string[], targetId: string | null) => void) | undefined;
  /** Context-menu entries for the rows it opens on (the selection). */
  readonly contextMenu?: ((ids: readonly string[]) => readonly MenuEntry[]) | undefined;
  readonly onMenuAction?: ((action: string, ids: readonly string[]) => void) | undefined;
  /** Hover actions. Pointer shortcuts only: every one must also be in `contextMenu`. */
  readonly rowActions?: ((node: TreeNode) => readonly TreeRowAction[]) | undefined;
  readonly onRowAction?: ((action: string, id: string) => void) | undefined;
  readonly className?: string | undefined;
}

export type { TreeRowAction } from './model.js';

const TYPEAHEAD_RESET_MS = 500;
const AUTO_EXPAND_MS = 700;
const AUTO_SCROLL_EDGE = 32;
const AUTO_SCROLL_STEP = 12;

/** Row height in px from `--row-height`, kept current across density and zoom changes. */
const isToggleModifier = (e: { ctrlKey: boolean; metaKey: boolean }): boolean =>
  e.ctrlKey || e.metaKey;

/**
 * The explorer: an APG tree view (prompt 03 §4), virtualised with `@tanstack/react-virtual`.
 *
 * - Focus: one Tab stop (roving tabindex); ↑/↓ move, → expands or enters, ← collapses or goes to
 *   the parent, Home/End, `*` expands siblings, type-ahead.
 * - Selection (`aria-multiselectable`): arrows select; Shift extends; Ctrl/⌘ moves focus only and
 *   Ctrl/⌘+Space toggles; Ctrl/⌘+A selects all. Clicks work the same way.
 * - Visibility: directories carry `aria-checked` (tri-state); Space toggles it, as does the box.
 * - Enter activates, F2 renames inline, Shift+F10 / menu key open the context menu.
 * - Drag and drop moves rows onto directories, with auto-expand and auto-scroll. Dropping on the
 *   space below the rows, or on a top-level item, moves them out to the top level.
 *
 * Data, expansion, selection and visibility are controlled props.
 */
export function Tree({
  label,
  roots: given,
  expanded,
  onExpandedChange,
  selected,
  onSelectionChange,
  checked,
  onCheckedChange,
  onItemsVisibleChange,
  onAction,
  onRename,
  creating,
  canDrop,
  onMove,
  contextMenu,
  onMenuAction,
  rowActions,
  onRowAction,
  className,
}: TreeProps): ReactNode {
  const { t, locale } = useI18n();
  const { theme } = useAppearance();
  const scrollRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const rowHeight = useMeasuredSize(probeRef, 24);

  const newParent = creating?.parentId;
  const roots = useMemo(
    () => (newParent === undefined ? given : withNewRow(given, newParent)),
    [given, newParent],
  );
  const rows = useMemo(() => flattenTree(roots, expanded), [roots, expanded]);
  const index = useMemo(() => indexTree(roots), [roots]);
  const visibility = useMemo(() => visibilityStates(given, checked), [given, checked]);
  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.node.id, i])), [rows]);
  const collator = useMemo(() => new Intl.Collator(locale, { sensitivity: 'base' }), [locale]);

  const [focusId, setFocusId] = useState<string | null>(null);
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{
    id: string;
    value: string;
    error: string | null;
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [menuIds, setMenuIds] = useState<readonly string[]>([]);
  // Bumped whenever focus must move to the focused row (keyboard moves, end of rename).
  const [focusRequest, setFocusRequest] = useState(0);
  const typeahead = useRef({ query: '', at: 0 });
  const dragging = useRef<readonly string[] | null>(null);
  const [rootTarget, setRootTarget] = useState(false);
  const expandTimer = useRef<{ id: string; timer: number } | null>(null);

  // The focused row, or the nearest visible ancestor when its directory collapsed, or the first.
  const focusIndex = useMemo(() => {
    for (let id = focusId; id !== null; id = index.parentOf.get(id) ?? null) {
      const i = rowIndex.get(id);
      if (i !== undefined) return i;
    }
    return rows.length > 0 ? 0 : -1;
  }, [focusId, rowIndex, index, rows.length]);

  // A new name field opens as soon as it is asked for.
  const [shownNew, setShownNew] = useState<TreeCreating['parentId'] | undefined>(undefined);
  if (shownNew !== newParent) {
    setShownNew(newParent);
    if (newParent !== undefined) setRenaming({ id: NEW_ID, value: '', error: null });
    else if (renaming?.id === NEW_ID) setRenaming(null);
  }
  const renameIndex = renaming === null ? undefined : rowIndex.get(renaming.id);

  // TanStack Virtual returns fresh functions each render, so React Compiler skips this component;
  // the expensive values above are memoised by hand.
  // eslint-disable-next-line react-hooks/incompatible-library -- known, see comment above
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 12,
    // Keep the focused row mounted so focus never drops to <body> while scrolling.
    rangeExtractor: (range) => {
      const ids = defaultRangeExtractor(range);
      for (const i of [focusIndex, renameIndex ?? -1]) {
        if (i >= 0 && !ids.includes(i)) ids.push(i);
      }
      return ids.sort((a, b) => a - b);
    },
  });

  useEffect(() => {
    if (renameIndex !== undefined) virtualizer.scrollToIndex(renameIndex, { align: 'auto' });
  }, [renameIndex, virtualizer]);

  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  // Keyboard moves scroll the focused row into view, then focus it.
  const lastRequest = useRef(0);
  useLayoutEffect(() => {
    if (focusRequest === lastRequest.current || focusIndex < 0) return;
    lastRequest.current = focusRequest;
    virtualizer.scrollToIndex(focusIndex, { align: 'auto' });
    // Synchronous: the range extractor keeps the focused row mounted in this very commit. A
    // deferred focus could land after a later focus change (e.g. the rename field) and steal it.
    const id = rows[focusIndex]?.node.id ?? '';
    scrollRef.current
      ?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true });
  }, [focusRequest, focusIndex, rows, virtualizer]);

  const menuEntries = contextMenu?.(menuIds) ?? [];
  // "rename" is the tree's own: it starts once the closing menu has given the focus back.
  const renameTimer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      window.clearTimeout(renameTimer.current);
    },
    [],
  );
  const context = useContextMenu(menuEntries, label, (action) => {
    const id = menuIds[0];
    const row = id === undefined ? undefined : rows[rowIndex.get(id) ?? -1];
    if (action === 'rename' && menuIds.length === 1 && row !== undefined) {
      renameTimer.current = window.setTimeout(() => {
        startRename(row);
      }, 100);
    } else onMenuAction?.(action, menuIds);
  });

  const focusRow = (i: number): void => {
    const row = rows[i];
    if (!row) return;
    setFocusId(row.node.id);
    setFocusRequest((n) => n + 1);
  };

  const selectOnly = (id: string): void => {
    onSelectionChange(new Set([id]));
    setAnchorId(id);
  };

  const toggleSelected = (id: string): void => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectionChange(next);
    setAnchorId(id);
  };

  /** Focus row `i` and update the selection the way an arrow key or click does. */
  const moveTo = (
    i: number,
    mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ): void => {
    const row = rows[i];
    if (!row) return;
    focusRow(i);
    if (mods.shiftKey) {
      const anchor = anchorId === null ? i : (rowIndex.get(anchorId) ?? i);
      onSelectionChange(new Set(rangeIds(rows, anchor, i)));
    } else if (!isToggleModifier(mods)) {
      selectOnly(row.node.id);
    }
  };

  const setExpanded = (id: string, open: boolean): void => {
    if (expanded.has(id) === open) return;
    const next = new Set(expanded);
    if (open) next.add(id);
    else next.delete(id);
    onExpandedChange(next);
  };

  const toggleVisible = (row: TreeRow): void => {
    const change = (ids: readonly string[], visible: boolean): void => {
      if (ids.length > 0) onItemsVisibleChange?.(ids, visible);
    };
    if (row.node.kind === 'directory') {
      const state = visibility.get(row.node.id) ?? 'unchecked';
      onCheckedChange(toggleVisibility(row.node, checked, state));
      if (state !== 'checked') change(hiddenItemIds(row.node), true);
      return;
    }
    if (row.node.visible === undefined) return;
    const parent = row.parentId === null ? undefined : index.byId.get(row.parentId);
    const next = toggleItem(row.node, parent?.kind === 'directory' ? parent : undefined, checked);
    change(next.hide, false);
    change(next.show, true);
    if (next.check !== undefined) onCheckedChange(new Set([...checked, next.check]));
  };

  const startRename = (row: TreeRow): void => {
    if (!onRename || row.node.isReadOnly) return;
    setRenaming({ id: row.node.id, value: row.node.name, error: null });
  };

  const endRename = (commit: boolean): void => {
    if (!renaming) return;
    const value = renaming.value.trim();
    if (renaming.id === NEW_ID) {
      if (commit && value !== '') {
        const refused = creating?.onCommit(value) ?? null;
        if (refused !== null) setRenaming({ ...renaming, error: refused });
        else setRenaming(null);
      } else {
        setRenaming(null);
        creating?.onCancel();
      }
      return;
    }
    const original = index.byId.get(renaming.id)?.name;
    if (commit && value !== original && onRename) {
      const error = onRename(renaming.id, value);
      if (error !== null) {
        setRenaming({ ...renaming, error });
        return;
      }
    }
    setRenaming(null);
    setFocusId(renaming.id);
    setFocusRequest((n) => n + 1);
  };

  const openMenuFor = (ids: readonly string[], element: HTMLElement): void => {
    if (!contextMenu) return;
    setMenuIds(ids);
    context.openFor(element);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (renaming || rows.length === 0) return;
    const i = focusIndex;
    const row = rows[i];
    if (!row) return;
    const node = row.node;
    let handled = true;
    switch (e.key) {
      case 'ArrowDown':
        moveTo(Math.min(rows.length - 1, i + 1), e);
        break;
      case 'ArrowUp':
        moveTo(Math.max(0, i - 1), e);
        break;
      case 'Home':
        moveTo(0, e);
        break;
      case 'End':
        moveTo(rows.length - 1, e);
        break;
      case 'ArrowRight':
        if (node.kind === 'directory' && node.children.length > 0) {
          if (!row.expanded) setExpanded(node.id, true);
          else moveTo(i + 1, { shiftKey: false, ctrlKey: false, metaKey: false });
        }
        break;
      case 'ArrowLeft':
        if (row.expanded) setExpanded(node.id, false);
        else if (row.parentId !== null) {
          const p = rowIndex.get(row.parentId);
          if (p !== undefined) moveTo(p, { shiftKey: false, ctrlKey: false, metaKey: false });
        }
        break;
      case 'Enter':
        onAction?.(node.id);
        break;
      case ' ':
        if (isToggleModifier(e)) toggleSelected(node.id);
        else if (node.kind === 'directory' || node.visible !== undefined) toggleVisible(row);
        else toggleSelected(node.id);
        break;
      case 'F2':
        startRename(row);
        break;
      case '*': {
        const siblings = rows.filter(
          (r) => r.parentId === row.parentId && r.node.kind === 'directory',
        );
        const next = new Set(expanded);
        for (const s of siblings) next.add(s.node.id);
        onExpandedChange(next);
        break;
      }
      case 'F10':
      case 'ContextMenu':
        if (e.key === 'F10' && !e.shiftKey) {
          handled = false;
          break;
        }
        {
          const ids = selected.has(node.id) ? [...selected] : [node.id];
          if (!selected.has(node.id)) selectOnly(node.id);
          const el = e.target instanceof HTMLElement ? e.target : null;
          if (el) openMenuFor(ids, el);
        }
        break;
      default:
        if ((e.key === 'a' || e.key === 'A') && isToggleModifier(e)) {
          onSelectionChange(new Set(rows.map((r) => r.node.id)));
        } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const now = performance.now();
          const ta = typeahead.current;
          const query =
            now - ta.at > TYPEAHEAD_RESET_MS || ta.query === e.key ? e.key : ta.query + e.key;
          typeahead.current = { query, at: now };
          const hit = typeaheadIndex(rows, i, query, collator);
          if (hit >= 0) moveTo(hit, { shiftKey: false, ctrlKey: false, metaKey: false });
        } else handled = false;
    }
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onRowClick = (e: MouseEvent<HTMLDivElement>, i: number): void => {
    const id = rows[i]?.node.id;
    if (id === undefined || renaming?.id === id) return;
    if (isToggleModifier(e)) {
      focusRow(i);
      toggleSelected(id);
    } else moveTo(i, e);
  };

  // ---- Drag and drop ---------------------------------------------------------------------------

  /**
   * The directory a row stands for as a drop target: itself, or an item's parent directory (null
   * for a top-level item, meaning the top level).
   */
  const dropDirectoryOf = (row: TreeRow): string | null =>
    row.node.kind === 'directory' ? row.node.id : row.parentId;

  /** Those of the dragged rows that are inside a directory, so can move out to the top level. */
  const nested = (ids: readonly string[]): string[] =>
    ids.filter((id) => (index.parentOf.get(id) ?? null) !== null);

  const allowsDrop = (ids: readonly string[], target: string | null): boolean => {
    if (target === null) return nested(ids).length > 0;
    const dir = index.byId.get(target);
    if (dir?.kind !== 'directory' || dir.isReadOnly) return false;
    if (ids.some((id) => isWithin(target, id, index.parentOf))) return false;
    return canDrop?.(ids, target) ?? true;
  };

  const clearExpandTimer = (): void => {
    if (expandTimer.current) window.clearTimeout(expandTimer.current.timer);
    expandTimer.current = null;
  };

  const onRowDragStart = (e: DragEvent<HTMLDivElement>, id: string): void => {
    const ids = selected.has(id) ? [...selected] : [id];
    if (!selected.has(id)) selectOnly(id);
    dragging.current = ids;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ids.map((x) => index.byId.get(x)?.name ?? x).join('\n'));
  };

  const onRowDragOver = (e: DragEvent<HTMLDivElement>, row: TreeRow): void => {
    const ids = dragging.current;
    const target = dropDirectoryOf(row);
    if (!ids || !allowsDrop(ids, target)) {
      setDropTarget(null);
      setRootTarget(false);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropTarget(target);
    setRootTarget(target === null);
    // Hovering a collapsed directory opens it after a pause.
    if (row.node.kind === 'directory' && !row.expanded && row.node.children.length > 0) {
      if (expandTimer.current?.id !== row.node.id) {
        clearExpandTimer();
        const id = row.node.id;
        expandTimer.current = {
          id,
          timer: window.setTimeout(() => {
            setExpanded(id, true);
          }, AUTO_EXPAND_MS),
        };
      }
    } else clearExpandTimer();
  };

  const onRowDrop = (e: DragEvent<HTMLDivElement>, row: TreeRow): void => {
    const ids = dragging.current;
    const target = dropDirectoryOf(row);
    dropOn(e, ids, target);
  };

  const dropOn = (
    e: DragEvent<HTMLDivElement>,
    ids: readonly string[] | null,
    target: string | null,
  ): void => {
    onDragEnd();
    if (!ids || !allowsDrop(ids, target)) return;
    e.preventDefault();
    onMove?.(target === null ? nested(ids) : ids, target);
  };

  /** Whether a drag event happened on the empty part of the tree rather than on a row. */
  const offRows = (e: DragEvent<HTMLDivElement>): boolean =>
    (e.target as Element).closest('[role="treeitem"]') === null;

  const onDragEnd = (): void => {
    dragging.current = null;
    setDropTarget(null);
    setRootTarget(false);
    clearExpandTimer();
  };

  // Auto-scroll while dragging near the top or bottom edge.
  const onContainerDragOver = (e: DragEvent<HTMLDivElement>): void => {
    const el = scrollRef.current;
    if (!el || !dragging.current) return;
    const r = el.getBoundingClientRect();
    if (e.clientY < r.top + AUTO_SCROLL_EDGE) el.scrollTop -= AUTO_SCROLL_STEP;
    else if (e.clientY > r.bottom - AUTO_SCROLL_EDGE) el.scrollTop += AUTO_SCROLL_STEP;

    if (!offRows(e)) return;
    clearExpandTimer();
    setDropTarget(null);
    const allowed = allowsDrop(dragging.current, null);
    setRootTarget(allowed);
    if (allowed) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    }
  };

  // ---- Rendering --------------------------------------------------------------------------------

  const colorOf = (node: TreeNode): string | undefined => {
    if (node.color === undefined) return undefined;
    const full = ITEM_COLOR_HEX[theme][node.color].dot;
    return node.kind === 'item' && node.shade !== undefined
      ? `color-mix(in oklab, ${full} ${String(SHADE_PERCENT[node.shade])}%, var(--surface))`
      : full;
  };

  // Rows are memoised; they reach the latest closures through this ref. It is refreshed after
  // every commit (not during render, which a discarded concurrent render could leave stale);
  // no event can reach a row before its first layout effect.
  const handlers = useRef<TreeRowHandlers>(null as unknown as TreeRowHandlers);
  // No dependency list on purpose: it must refresh after every render. It only stores functions.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional every-commit refresh
  useLayoutEffect(() => {
    handlers.current = {
      click: onRowClick,
      doubleClick: (id) => {
        if (renaming?.id !== id) onAction?.(id);
      },
      contextMenu: (e, id) => {
        if (!contextMenu) return;
        const ids = selected.has(id) ? [...selected] : [id];
        if (!selected.has(id)) selectOnly(id);
        setFocusId(id);
        setMenuIds(ids);
        context.targetProps.onContextMenu(e);
      },
      focus: setFocusId,
      toggleExpanded: setExpanded,
      toggleVisible,
      rowAction: (action, id) => {
        onRowAction?.(action, id);
      },
      dragStart: onRowDragStart,
      dragOver: onRowDragOver,
      dragLeave: () => {
        setDropTarget(null);
        setRootTarget(false);
      },
      drop: onRowDrop,
      dragEnd: onDragEnd,
      renameChange: (value) => {
        if (renaming) setRenaming({ ...renaming, value, error: null });
      },
      renameKey: (key) => {
        endRename(key === 'Enter');
      },
      renameBlur: () => {
        // Blur keeps a valid name and drops an invalid one (no error left dangling).
        if (renaming?.error === null) endRename(true);
        else endRename(false);
      },
    };
  });

  return (
    <>
      {/* The tree owns its keyboard model; rows are focused with a roving tabindex. */}
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- focus lives on the treeitems */}
      <div
        ref={scrollRef}
        role="tree"
        aria-label={label}
        aria-multiselectable
        className={cx(styles.tree, className)}
        onKeyDown={onKeyDown}
        onClick={(e) => {
          if ((e.target as Element).closest('[role="treeitem"]') === null && selected.size > 0)
            onSelectionChange(new Set());
        }}
        data-drop-root={rootTarget || undefined}
        onDragOver={onContainerDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setRootTarget(false);
        }}
        onDrop={(e) => {
          if (offRows(e)) dropOn(e, dragging.current, null);
        }}
      >
        <div ref={probeRef} className={styles.probe} aria-hidden />
        <div
          role="none"
          className={styles.sizer}
          style={{
            blockSize: virtualizer.getTotalSize() + (onMove === undefined ? 0 : rowHeight),
          }}
        >
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index];
            if (!row) return null;
            const node = row.node;
            const isDir = node.kind === 'directory';
            return (
              <TreeRowView
                key={node.id}
                row={row}
                index={v.index}
                start={v.start}
                height={rowHeight}
                isFocusStop={v.index === focusIndex}
                isSelected={selected.has(node.id)}
                isDropTarget={isDir && dropTarget === node.id}
                visibility={
                  isDir
                    ? (visibility.get(node.id) ?? (node.id === NEW_ID ? 'checked' : 'unchecked'))
                    : node.visible === undefined
                      ? undefined
                      : node.visible && (row.parentId === null || checked.has(row.parentId))
                        ? 'checked'
                        : 'unchecked'
                }
                rename={renaming?.id === node.id ? renaming : null}
                color={colorOf(node)}
                draggable={
                  renaming?.id !== node.id && node.isReadOnly !== true && onMove !== undefined
                }
                rowActions={rowActions}
                t={t}
                handlers={handlers}
              />
            );
          })}
        </div>
      </div>
      {context.menu}
    </>
  );
}
