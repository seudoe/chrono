import { type ReactNode, useDeferredValue, useMemo, useState } from 'react';
import { Button } from '../forms/Button.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { createRanker } from './fuzzy.js';
import { PickDialog } from './PickDialog.js';
import { type PickEntry, PickSurface } from './PickSurface.js';
import styles from './pick.module.css';

interface QuickPickBase {
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Accessible name and visible title, e.g. "Move 2 items to…". */
  readonly title: string;
  readonly placeholder?: string | undefined;
  readonly entries: readonly PickEntry[];
  /** Ids used recently, most recent first; they lead an empty query and get a ranking boost. */
  readonly recent?: readonly string[] | undefined;
  /** Show group headings when the query is empty. */
  readonly grouped?: boolean | undefined;
  readonly emptyMessage?: string | undefined;
}

export interface SingleQuickPickProps extends QuickPickBase {
  readonly selectionMode?: 'single' | undefined;
  readonly onPick: (id: string) => void;
}

export interface MultipleQuickPickProps extends QuickPickBase {
  readonly selectionMode: 'multiple';
  readonly defaultSelected?: readonly string[] | undefined;
  /** OK (or Ctrl/⌘+Enter) with the chosen ids. */
  readonly onPick: (ids: readonly string[]) => void;
}

export type QuickPickProps = SingleQuickPickProps | MultipleQuickPickProps;

/**
 * Generic pick (prompt 03 §4): used by the palette, "Move to…", and extensions'
 * `showQuickPick` (prompt 05). Fuzzy filter with highlighted matches; single pick runs on Enter,
 * multiple pick toggles with Enter and confirms with OK or Ctrl/⌘+Enter.
 */
export function QuickPick(props: QuickPickProps): ReactNode {
  // The modal unmounts its content when closed, so the body's state starts fresh on each open.
  return (
    <PickDialog isOpen={props.isOpen} onOpenChange={props.onOpenChange} label={props.title}>
      <QuickPickBody {...props} />
    </PickDialog>
  );
}

function QuickPickBody(props: QuickPickProps): ReactNode {
  const {
    onOpenChange,
    title,
    placeholder,
    entries,
    recent = [],
    grouped = false,
    emptyMessage,
  } = props;
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const multiple = props.selectionMode === 'multiple';
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(props.selectionMode === 'multiple' ? props.defaultSelected : undefined),
  );
  const [rank] = useState(() => createRanker<PickEntry>());
  const results = useMemo(() => rank(entries, deferred, recent), [rank, entries, deferred, recent]);

  const close = (): void => {
    onOpenChange(false);
  };
  const confirm = (): void => {
    if (props.selectionMode !== 'multiple') return;
    props.onPick(entries.filter((e) => selected.has(e.id)).map((e) => e.id));
    close();
  };

  return (
    // Ctrl/⌘+Enter confirms a multiple pick from anywhere in the dialog.

    <div
      className={styles.stack}
      onKeyDownCapture={(e) => {
        if (multiple && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          e.stopPropagation();
          confirm();
        }
      }}
    >
      <p className={styles.title}>{title}</p>
      <PickSurface
        label={title}
        placeholder={placeholder}
        inputValue={query}
        onInputChange={setQuery}
        results={results}
        grouped={grouped && deferred.trim() === ''}
        emptyMessage={emptyMessage}
        {...(props.selectionMode === 'multiple'
          ? {
              selectionMode: 'multiple' as const,
              selectedIds: selected,
              onSelectionChange: setSelected,
            }
          : {
              onAction: (id: string) => {
                props.onPick(id);
                close();
              },
            })}
      />
      {multiple && (
        <div className={styles.footer}>
          <span className={styles.count} aria-live="polite">
            {t('pick.selectedCount', { count: selected.size })}
          </span>
          <Button variant="secondary" onPress={close}>
            {t('dialog.cancel')}
          </Button>
          <Button variant="primary" onPress={confirm}>
            {t('pick.ok')}
          </Button>
        </div>
      )}
    </div>
  );
}
