import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import {
  type KeyboardEvent,
  memo,
  type ReactNode,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { KeyboardShortcut } from '../feedback/KeyboardShortcut.js';
import { Spinner } from '../feedback/Spinner.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon } from '../icons/Icon.js';
import { useMeasuredSize } from '../utils/useMeasuredSize.js';
import type { MatchRange, Ranked } from './fuzzy.js';
import { activeRow, moveActive, type PickEntry, type PickRow, pickRows } from './model.js';
import styles from './pick.module.css';

export type { PickEntry } from './model.js';

/** The label with matched ranges marked (weight and underline, not colour alone). */
export function Highlighted({
  text,
  ranges,
}: {
  readonly text: string;
  readonly ranges: readonly MatchRange[];
}): ReactNode {
  if (ranges.length === 0) return text;
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [s, e] of ranges) {
    if (s > at) parts.push(text.slice(at, s));
    parts.push(
      <mark key={s} className={styles.match}>
        {text.slice(s, e)}
      </mark>,
    );
    at = e;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** Rows with a detail or a disabled reason have a second line. */
const hasSecondLine = (item: PickEntry): boolean =>
  item.detail !== undefined || (item.isDisabled === true && item.disabledReason !== undefined);

export interface PickSurfaceProps {
  /** Accessible name of the field and the list. */
  readonly label: string;
  readonly placeholder?: string | undefined;
  readonly inputValue: string;
  readonly onInputChange: (value: string) => void;
  /** Already filtered and ranked. */
  readonly results: readonly Ranked<PickEntry>[];
  readonly grouped?: boolean | undefined;
  readonly selectionMode?: 'none' | 'multiple' | undefined;
  readonly selectedIds?: ReadonlySet<string> | undefined;
  readonly onSelectionChange?: ((ids: ReadonlySet<string>) => void) | undefined;
  /** Enter or click on an entry (single pick, or running a command). */
  readonly onAction?: ((id: string) => void) | undefined;
  readonly isLoading?: boolean | undefined;
  readonly emptyMessage?: string | undefined;
}

/**
 * APG combobox with a list popup that is always shown ("list autocomplete"): focus stays in the
 * field, ↑/↓/PageUp/PageDown move the highlight (`aria-activedescendant`), Enter acts on it
 * (or toggles it in a multiple pick), hovering highlights, clicking acts. Only the rows in view
 * are mounted (TanStack Virtual), plus the highlighted one so `aria-activedescendant` always
 * resolves. Hand-built rather than React Aria's Autocomplete + ListBox: those rebuild their
 * whole collection on every keystroke (65–130 ms with only 200 entries in development).
 */
export function PickSurface({
  label,
  placeholder,
  inputValue,
  onInputChange,
  results,
  grouped = false,
  selectionMode = 'none',
  selectedIds,
  onSelectionChange,
  onAction,
  isLoading = false,
  emptyMessage,
}: PickSurfaceProps): ReactNode {
  const { t } = useI18n();
  const baseId = useId();
  const listId = `${baseId}-list`;
  const optionId = (position: number): string => `${baseId}-o${String(position)}`;
  const multiple = selectionMode === 'multiple';

  const model = useMemo(() => pickRows(results, grouped), [results, grouped]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = activeRow(model, activeId);
  const activeOption = model.rows[active];

  const scrollRef = useRef<HTMLDivElement>(null);
  // Row sizes come from CSS (density tokens) through hidden probes: fixed sizes mean the
  // virtualiser never re-renders to measure freshly mounted rows.
  const headingProbe = useRef<HTMLDivElement>(null);
  const rowProbe = useRef<HTMLDivElement>(null);
  const detailProbe = useRef<HTMLDivElement>(null);
  const headingSize = useMeasuredSize(headingProbe, 26);
  const rowSize = useMeasuredSize(rowProbe, 28);
  const detailSize = useMeasuredSize(detailProbe, 44);
  // TanStack Virtual returns fresh functions each render, so React Compiler skips this component;
  // the rows model above is memoised by hand and the rows themselves are memo components.
  // eslint-disable-next-line react-hooks/incompatible-library -- known, see comment above
  const virtualizer = useVirtualizer({
    count: model.rows.length,
    getScrollElement: () => scrollRef.current,
    getItemKey: (i) => model.rows[i]?.key ?? i,
    estimateSize: (i) => {
      const row = model.rows[i];
      if (row?.kind !== 'option') return headingSize;
      return hasSecondLine(row.result.item) ? detailSize : rowSize;
    },
    overscan: 8,
    // Keep the highlighted row mounted so aria-activedescendant always names an element.
    rangeExtractor: (range) => {
      const ids = defaultRangeExtractor(range);
      if (active >= 0 && !ids.includes(active)) ids.push(active);
      return ids.sort((a, b) => a - b);
    },
  });

  useLayoutEffect(() => {
    virtualizer.measure();
  }, [headingSize, rowSize, detailSize, virtualizer]);

  // Keep the highlight in view (keyboard moves, a new query resetting it to the top).
  useLayoutEffect(() => {
    if (active >= 0) virtualizer.scrollToIndex(active, { align: 'auto' });
  }, [active, virtualizer]);

  const act = (row: PickRow | undefined): void => {
    if (row?.kind !== 'option' || row.result.item.isDisabled === true) return;
    const id = row.result.item.id;
    if (multiple) {
      const next = new Set(selectedIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      onSelectionChange?.(next);
    } else {
      onAction?.(id);
    }
  };

  // Stable callbacks for the memoised rows; they read the latest render's values.
  const latestAct = useRef(act);
  useLayoutEffect(() => {
    latestAct.current = act;
  });
  const rowCallbacks = useMemo(
    () => ({
      hover: (key: string) => {
        setActiveId(key);
      },
      pick: (row: PickRow) => {
        latestAct.current(row);
      },
    }),
    [],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? 0) / rowSize) - 1);
    const steps: Partial<Record<string, number>> = {
      ArrowDown: 1,
      ArrowUp: -1,
      PageDown: page,
      PageUp: -page,
    };
    const step = steps[e.key];
    if (step !== undefined && !e.altKey) {
      e.preventDefault();
      const next = moveActive(model, active, step);
      const row = model.rows[next];
      if (row) setActiveId(row.key);
      return;
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      act(activeOption);
    }
  };

  const virtualRows = virtualizer.getVirtualItems();
  // Mounted rows by group: each run becomes a `group` (named by its title) in the listbox.
  const runs: { group: number; items: typeof virtualRows }[] = [];
  for (const v of virtualRows) {
    const row = model.rows[v.index];
    if (!row) continue;
    const last = runs.at(-1);
    if (last?.group === row.group) last.items.push(v);
    else runs.push({ group: row.group, items: [v] });
  }

  const status = isLoading ? (
    <>
      <Spinner decorative size="sm" />
      <span>{t('pick.loading')}</span>
    </>
  ) : model.options.length === 0 ? (
    <span>{emptyMessage ?? t('pick.noResults')}</span>
  ) : null;

  return (
    <>
      <div className={styles.field}>
        <Icon name="search" size="sm" className={styles.fieldIcon} />
        <input
          className={styles.input}
          role="combobox"
          aria-label={label}
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          {...(activeOption?.kind === 'option' && {
            'aria-activedescendant': optionId(activeOption.position),
          })}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          {...(placeholder !== undefined && { placeholder })}
          value={inputValue}
          onChange={(e) => {
            setActiveId(null);
            onInputChange(e.target.value);
          }}
          onKeyDown={onKeyDown}
          // The field is the picker's whole purpose: typing must work right after Ctrl/⌘+P.
          // eslint-disable-next-line jsx-a11y/no-autofocus -- opened on demand, focus expected
          autoFocus
        />
      </div>
      {/* The scroller is the listbox itself: the combobox's popup, scrolled by moving the
          highlight (so it needs no tab stop of its own). */}
      <div
        ref={scrollRef}
        id={listId}
        role="listbox"
        aria-label={label}
        {...(multiple && { 'aria-multiselectable': true })}
        className={styles.list}
      >
        <div ref={headingProbe} className={`${styles.probe} ${styles.headingSize}`} aria-hidden />
        <div ref={rowProbe} className={`${styles.probe} ${styles.rowSize}`} aria-hidden />
        <div ref={detailProbe} className={`${styles.probe} ${styles.detailSize}`} aria-hidden />
        <div role="none" className={styles.sizer} style={{ blockSize: virtualizer.getTotalSize() }}>
          {runs.map((run) => {
            const title = model.groups[run.group];
            const rows = run.items.map((v) => {
              const row = model.rows[v.index];
              if (!row) return null;
              if (row.kind === 'heading') {
                return (
                  <div
                    key={row.key}
                    aria-hidden
                    className={styles.header}
                    style={{ insetBlockStart: v.start, blockSize: v.size }}
                  >
                    {row.title}
                  </div>
                );
              }
              return (
                <PickOption
                  key={row.key}
                  row={row}
                  id={optionId(row.position)}
                  setSize={model.options.length}
                  start={v.start}
                  size={v.size}
                  isActive={v.index === active}
                  isSelected={multiple ? (selectedIds?.has(row.key) ?? false) : v.index === active}
                  showCheck={multiple}
                  callbacks={rowCallbacks}
                />
              );
            });
            return title === undefined ? (
              rows
            ) : (
              <div
                key={`g${String(run.group)}`}
                role="group"
                aria-label={title}
                className={styles.contents}
              >
                {rows}
              </div>
            );
          })}
        </div>
      </div>
      <div role="status" className={status === null ? undefined : styles.status}>
        {status}
      </div>
    </>
  );
}

interface PickOptionProps {
  readonly row: Extract<PickRow, { kind: 'option' }>;
  readonly id: string;
  readonly setSize: number;
  readonly start: number;
  readonly size: number;
  readonly isActive: boolean;
  readonly isSelected: boolean;
  readonly showCheck: boolean;
  readonly callbacks: {
    readonly hover: (key: string) => void;
    readonly pick: (row: PickRow) => void;
  };
}

const PickOption = memo(function PickOption({
  row,
  id,
  setSize,
  start,
  size,
  isActive,
  isSelected,
  showCheck,
  callbacks,
}: PickOptionProps): ReactNode {
  const { t } = useI18n();
  const { item, ranges } = row.result;
  const disabled = item.isDisabled === true;
  const secondLine = !hasSecondLine(item)
    ? undefined
    : disabled && item.disabledReason !== undefined
      ? item.disabledReason
      : item.detail;
  return (
    // The combobox owns the keyboard (aria-activedescendant); rows only take the pointer.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- APG: options are not focusable; the combobox keeps focus
    <div
      id={id}
      role="option"
      aria-selected={isSelected}
      aria-disabled={disabled || undefined}
      aria-posinset={row.position}
      aria-setsize={setSize}
      data-focused={isActive || undefined}
      data-disabled={disabled || undefined}
      className={styles.option}
      style={{ insetBlockStart: start, blockSize: size }}
      onPointerMove={() => {
        if (!isActive && !disabled) callbacks.hover(row.key);
      }}
      // Keep focus in the field.
      onMouseDown={(e) => {
        e.preventDefault();
      }}
      onClick={() => {
        callbacks.pick(row);
      }}
    >
      {showCheck && (
        <span className={styles.check} data-selected={isSelected || undefined} aria-hidden>
          {isSelected && <Icon name="check" size="xs" />}
        </span>
      )}
      {item.icon && <Icon name={item.icon} size="sm" className={styles.optionIcon} />}
      <span className={styles.text}>
        {/* Named from content (label, description, second line, shortcut) so the name holds all
            visible text (WCAG 2.5.3); hidden separators make screen readers pause between parts. */}
        <span className={styles.label}>
          <Highlighted text={item.label} ranges={ranges} />
          {item.description !== undefined && (
            <>
              <span className="kalends-visually-hidden">{t('list.separator')}</span>
              <span className={styles.description}>{item.description}</span>
            </>
          )}
        </span>
        {secondLine !== undefined && (
          <span className={styles.detail}>
            <span className="kalends-visually-hidden">{t('list.separator')}</span>
            {secondLine}
          </span>
        )}
      </span>
      {item.shortcut !== undefined && (
        <span className={styles.shortcut}>
          <span className="kalends-visually-hidden">{t('list.separator')}</span>
          <KeyboardShortcut keys={item.shortcut} />
        </span>
      )}
    </div>
  );
});
