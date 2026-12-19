import { type DragEvent, type MouseEvent, memo, type ReactNode, type RefObject } from 'react';
import type { Translate } from '../i18n/translator.js';
import { Icon, priorityGlyph, typeGlyph } from '../icons/Icon.js';
import type { TreeNode, TreeRow, TreeRowAction, Visibility } from './model.js';
import styles from './tree.module.css';

/** Everything a row calls back into. One stable ref, so rows can be memoised. */
export interface TreeRowHandlers {
  click(e: MouseEvent<HTMLDivElement>, index: number): void;
  doubleClick(id: string): void;
  contextMenu(e: MouseEvent<HTMLDivElement>, id: string): void;
  focus(id: string): void;
  toggleExpanded(id: string, open: boolean): void;
  toggleVisible(row: TreeRow): void;
  rowAction(action: string, id: string): void;
  dragStart(e: DragEvent<HTMLDivElement>, id: string): void;
  dragOver(e: DragEvent<HTMLDivElement>, row: TreeRow): void;
  dragLeave(): void;
  drop(e: DragEvent<HTMLDivElement>, row: TreeRow): void;
  dragEnd(): void;
  renameChange(value: string): void;
  renameKey(key: 'Enter' | 'Escape'): void;
  renameBlur(): void;
}

export interface RenameState {
  readonly value: string;
  readonly error: string | null;
}

interface TreeRowViewProps {
  readonly row: TreeRow;
  readonly index: number;
  readonly start: number;
  readonly height: number;
  readonly isFocusStop: boolean;
  readonly isSelected: boolean;
  readonly isDropTarget: boolean;
  readonly visibility: Visibility | undefined;
  /** Rename state when this row is being renamed. */
  readonly rename: RenameState | null;
  readonly color: string | undefined;
  readonly draggable: boolean;
  readonly rowActions: ((node: TreeNode) => readonly TreeRowAction[]) | undefined;
  readonly t: Translate;
  readonly handlers: RefObject<TreeRowHandlers>;
}

function Cues({ node, t }: { readonly node: TreeNode; readonly t: Translate }): ReactNode {
  const cues: ReactNode[] = [];
  if (node.kind === 'directory') {
    if (node.count !== undefined && node.count > 0) {
      cues.push(
        <span key="count" className={styles.count}>
          <span aria-hidden>{node.count}</span>
          <span className="synqroy-visually-hidden">{t('count.items', { count: node.count })}</span>
        </span>,
      );
    }
  } else {
    const p = node.priority;
    const glyph = p === 3 || p === 4 ? priorityGlyph(p) : undefined;
    if (glyph) {
      cues.push(
        <Icon
          key="p"
          name={glyph}
          size="sm"
          label={t(p === 4 ? 'priority.4' : 'priority.3')}
          className={styles.cueDanger}
        />,
      );
    }
    if (node.tentative)
      cues.push(
        <Icon key="tent" name="availability-tentative" size="sm" label={t('state.tentative')} />,
      );
    if (node.completed) {
      cues.push(
        <Icon
          key="done"
          name="circle-check"
          size="sm"
          label={t('state.completed')}
          className={styles.cueSuccess}
        />,
      );
    }
    if (node.missed) {
      cues.push(
        <Icon
          key="missed"
          name="triangle-alert"
          size="sm"
          label={t('state.missed')}
          className={styles.cueDanger}
        />,
      );
    }
    if (node.past) {
      cues.push(
        <span key="past" className="synqroy-visually-hidden">
          {t('state.past')}
        </span>,
      );
    }
    if (node.cancelled) {
      cues.push(
        <span key="cx" className="synqroy-visually-hidden">
          {t('state.cancelled')}
        </span>,
      );
    }
    if (node.overdue) {
      cues.push(
        <Icon
          key="od"
          name="triangle-alert"
          size="sm"
          label={t('state.overdue')}
          className={styles.cueWarning}
        />,
      );
    }
    if (node.pendingSync) {
      cues.push(
        <Icon
          key="ps"
          name="refresh"
          size="sm"
          label={t('state.pendingSync')}
          className={styles.cueMuted}
        />,
      );
    }
    if (node.failedSave) {
      cues.push(
        <Icon
          key="fs"
          name="circle-alert"
          size="sm"
          label={t('state.failedSave')}
          className={styles.cueDanger}
        />,
      );
    }
    if (node.date !== undefined) {
      cues.push(
        <span key="date" className={styles.date}>
          {node.date}
        </span>,
      );
    }
  }
  if (node.managedBy !== undefined) {
    const label = t('state.managedBy', { name: node.managedBy });
    const logo = node.kind === 'item' ? node.logo : undefined;
    cues.push(
      logo === undefined ? (
        <Icon key="ext" name="puzzle" size="sm" label={label} className={styles.cueMuted} />
      ) : (
        <img key="ext" src={logo} alt={label} title={label} width={14} height={14} />
      ),
    );
  }
  if (node.isReadOnly)
    cues.push(
      <Icon
        key="ro"
        name="lock"
        size="sm"
        label={t('state.readOnly')}
        className={styles.cueMuted}
      />,
    );
  return <span className={styles.cues}>{cues}</span>;
}

function RenameField({
  id,
  rename,
  t,
  handlers,
}: {
  readonly id: string;
  readonly rename: RenameState;
  readonly t: Translate;
  readonly handlers: RefObject<TreeRowHandlers>;
}): ReactNode {
  const errorId = `tree-rename-error-${id}`;
  return (
    <span className={styles.renameBox}>
      <input
        className={styles.renameInput}
        aria-label={t('tree.rename')}
        aria-invalid={rename.error !== null}
        {...(rename.error !== null && { 'aria-describedby': errorId })}
        value={rename.value}
        // Focus moves into the field the moment rename starts (F2), as in every file explorer.
        // eslint-disable-next-line jsx-a11y/no-autofocus -- inline rename takes focus by design
        autoFocus
        onFocus={(e) => {
          e.currentTarget.select();
        }}
        onChange={(e) => {
          handlers.current.renameChange(e.target.value);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault();
            handlers.current.renameKey(e.key);
          }
        }}
        onBlur={() => {
          handlers.current.renameBlur();
        }}
        onClick={(e) => {
          e.stopPropagation();
        }}
      />
      {rename.error !== null && (
        <span id={errorId} role="alert" className={styles.renameError}>
          {rename.error}
        </span>
      )}
    </span>
  );
}

/** One tree row. Memoised: scrolling renders only rows that enter the window. */
export const TreeRowView = memo(function TreeRowView({
  row,
  index,
  start,
  height,
  isFocusStop,
  isSelected,
  isDropTarget,
  visibility,
  rename,
  color,
  draggable,
  rowActions,
  t,
  handlers,
}: TreeRowViewProps): ReactNode {
  const node = row.node;
  const isDir = node.kind === 'directory';
  const hasChildren = isDir && node.children.length > 0;
  const actions = rename === null ? (rowActions?.(node) ?? []) : [];
  return (
    // Keys are handled once on the tree (APG composite widget), not per row.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- keyboard model lives on role=tree
    <div
      role="treeitem"
      data-row-id={node.id}
      aria-level={row.level}
      aria-setsize={row.setsize}
      aria-posinset={row.posinset}
      aria-selected={isSelected}
      {...(hasChildren && { 'aria-expanded': row.expanded })}
      {...(visibility !== undefined && {
        'aria-checked': visibility === 'mixed' ? 'mixed' : visibility === 'checked',
      })}
      tabIndex={isFocusStop ? 0 : -1}
      className={styles.row}
      data-selected={isSelected || undefined}
      data-drop-target={isDropTarget || undefined}
      data-cancelled={(!isDir && node.cancelled === true) || undefined}
      data-completed={(!isDir && node.completed === true) || undefined}
      data-past={(!isDir && node.past === true) || undefined}
      style={{
        transform: `translateY(${String(start)}px)`,
        blockSize: height,
        ['--level' as string]: row.level,
      }}
      draggable={draggable}
      onFocus={(e) => {
        if (e.target === e.currentTarget) handlers.current.focus(node.id);
      }}
      onClick={(e) => {
        handlers.current.click(e, index);
      }}
      onDoubleClick={() => {
        handlers.current.doubleClick(node.id);
      }}
      onContextMenu={(e) => {
        handlers.current.contextMenu(e, node.id);
      }}
      onDragStart={(e) => {
        handlers.current.dragStart(e, node.id);
      }}
      onDragOver={(e) => {
        handlers.current.dragOver(e, row);
      }}
      onDragLeave={() => {
        handlers.current.dragLeave();
      }}
      onDrop={(e) => {
        handlers.current.drop(e, row);
      }}
      onDragEnd={() => {
        handlers.current.dragEnd();
      }}
    >
      <span className={styles.indent} aria-hidden />
      {hasChildren ? (
        // Pointer shortcut for →/←; the row itself is the keyboard target.
        <span
          className={styles.twisty}
          data-expanded={row.expanded || undefined}
          aria-hidden
          onClick={(e) => {
            e.stopPropagation();
            handlers.current.toggleExpanded(node.id, !row.expanded);
          }}
        >
          <Icon name="chevron-right" size="sm" />
        </span>
      ) : (
        <span className={styles.twistySpacer} aria-hidden />
      )}
      {visibility !== undefined && (
        // Pointer target for the row's aria-checked state; Space on the row is the keyboard path.
        <span
          className={styles.check}
          data-state={visibility}
          aria-hidden
          onClick={(e) => {
            e.stopPropagation();
            handlers.current.toggleVisible(row);
          }}
        >
          {visibility === 'checked' && <Icon name="check" size="xs" />}
          {visibility === 'mixed' && <Icon name="minus" size="xs" />}
        </span>
      )}
      <span className={styles.glyph} style={color === undefined ? undefined : { color }}>
        {isDir ? (
          <Icon name={row.expanded ? 'folder-open-filled' : 'folder-filled'} size="sm" />
        ) : (
          <Icon name={typeGlyph(node.type)} size="sm" label={t(`type.${node.type}`)} />
        )}
      </span>
      {rename === null ? (
        <span className={styles.name}>{node.name}</span>
      ) : (
        <RenameField id={node.id} rename={rename} t={t} handlers={handlers} />
      )}
      <Cues node={node} t={t} />
      {actions.length > 0 && (
        <span className={styles.actions}>
          {actions.map((a) => (
            <button
              key={a.id}
              type="button"
              tabIndex={-1}
              className={styles.action}
              aria-label={a.label}
              title={a.label}
              onClick={(e) => {
                e.stopPropagation();
                handlers.current.rowAction(a.id, node.id);
              }}
            >
              <Icon name={a.icon} size="sm" />
            </button>
          ))}
        </span>
      )}
    </div>
  );
});
