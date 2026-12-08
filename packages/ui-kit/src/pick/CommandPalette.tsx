import { type ReactNode, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import type { IconName } from '../icons/Icon.js';
import { createRanker, fuzzyMatch, type Ranked, rankItems } from './fuzzy.js';
import { PALETTE_PREFIX, type PaletteMode, parsePaletteInput } from './palette-modes.js';
import { PickDialog } from './PickDialog.js';
import { type PickEntry, PickSurface } from './PickSurface.js';

export interface PaletteCommand {
  readonly id: string;
  readonly label: string;
  /** Shown after the label and used for grouping ("View", "Calendar"). */
  readonly category?: string | undefined;
  readonly shortcut?: string | undefined;
  readonly keywords?: readonly string[] | undefined;
  readonly isDisabled?: boolean | undefined;
  readonly disabledReason?: string | undefined;
}

/** An async result provider; it must stop work when `signal` aborts (the query changed). */
export type PaletteSearch = (
  query: string,
  signal: AbortSignal,
) => Promise<readonly PickEntry[]> | readonly PickEntry[];

export interface CommandPaletteProps {
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Input on open: `>` when opened with Ctrl/⌘+Shift+P, empty with Ctrl/⌘+P. */
  readonly initialValue?: string | undefined;
  readonly commands: readonly PaletteCommand[];
  /** Command ids, most recent first. */
  readonly recentCommands?: readonly string[] | undefined;
  readonly onRunCommand: (id: string) => void;
  /** No prefix: items and directories. */
  readonly searchItems?: PaletteSearch | undefined;
  /** `#`: tags. */
  readonly searchTags?: PaletteSearch | undefined;
  /** `@`: saved views. */
  readonly searchViews?: PaletteSearch | undefined;
  /** A pick in the go-to, tag or view modes. */
  readonly onPick?: ((mode: 'goto' | 'tags' | 'views', id: string) => void) | undefined;
}

const MODE_ICON: Record<Exclude<PaletteMode, 'help'>, IconName> = {
  commands: 'keyboard',
  goto: 'file',
  tags: 'list',
  views: 'eye',
};

interface AsyncState {
  readonly key: string;
  readonly entries: readonly PickEntry[];
  readonly status: 'done' | 'error';
}

/**
 * Command palette (prompt 03 §4): one field, modes by prefix: `>` commands, none = go to an
 * item or directory, `#` tags, `@` saved views, `?` help. Fuzzy matching with highlighted
 * ranges, recent commands first, keybinding hints, grouping by category, async providers with a
 * loading row and cancellation. Ranking runs on a deferred value, and the list is virtualised.
 */
export function CommandPalette(props: CommandPaletteProps): ReactNode {
  const { t } = useI18n();
  // The modal unmounts its content when closed, so the body's state starts fresh on each open.
  return (
    <PickDialog isOpen={props.isOpen} onOpenChange={props.onOpenChange} label={t('palette.label')}>
      <PaletteBody {...props} />
    </PickDialog>
  );
}

function PaletteBody({
  onOpenChange,
  initialValue = '',
  commands,
  recentCommands = [],
  onRunCommand,
  searchItems,
  searchTags,
  searchViews,
  onPick,
}: CommandPaletteProps): ReactNode {
  const { t } = useI18n();
  const [value, setValue] = useState(initialValue);
  const deferred = useDeferredValue(value);
  const [rankCommands] = useState(() => createRanker<PickEntry>());
  const [asyncState, setAsyncState] = useState<AsyncState>({
    key: '',
    entries: [],
    status: 'done',
  });

  const providers: Partial<Record<PaletteMode, PaletteSearch>> = useMemo(
    () => ({
      ...(searchItems && { goto: searchItems }),
      ...(searchTags && { tags: searchTags }),
      ...(searchViews && { views: searchViews }),
    }),
    [searchItems, searchTags, searchViews],
  );
  const available = useMemo(
    () => new Set<PaletteMode>(['commands', 'help', ...(Object.keys(providers) as PaletteMode[])]),
    [providers],
  );
  const { mode, query } = parsePaletteInput(deferred, available);
  const asyncKey = `${mode}\u0000${query}`;
  const provider = mode === 'commands' || mode === 'help' ? undefined : providers[mode];

  // Async providers: one request per (mode, query); a newer query aborts the older one. State
  // is only set when a request settles; "loading" is derived from the key below.
  useEffect(() => {
    if (!provider) return;
    const controller = new AbortController();
    Promise.resolve()
      .then(() => provider(query, controller.signal))
      .then(
        (entries) => {
          if (!controller.signal.aborted) setAsyncState({ key: asyncKey, entries, status: 'done' });
        },
        () => {
          if (!controller.signal.aborted)
            setAsyncState({ key: asyncKey, entries: [], status: 'error' });
        },
      );
    return () => {
      controller.abort();
    };
  }, [query, asyncKey, provider]);

  const commandEntries = useMemo<PickEntry[]>(() => {
    const recent = new Set(recentCommands);
    return commands.map((c) => ({
      id: c.id,
      label: c.label,
      description: c.category,
      shortcut: c.shortcut,
      keywords: [...(c.keywords ?? []), ...(c.category === undefined ? [] : [c.category])],
      isDisabled: c.isDisabled,
      disabledReason: c.disabledReason,
      group: recent.has(c.id) ? t('palette.recent') : (c.category ?? t('palette.other')),
    }));
  }, [commands, recentCommands, t]);

  const helpEntries = useMemo<PickEntry[]>(
    () =>
      (['commands', 'goto', 'tags', 'views', 'help'] as const)
        .filter((m) => available.has(m))
        .map((m) => ({
          id: m,
          label: m === 'goto' ? t('palette.mode.goto') : t(`palette.mode.${m}`),
          description: m === 'goto' ? undefined : PALETTE_PREFIX[m],
          ...(m !== 'help' && { icon: MODE_ICON[m] }),
        })),
    [available, t],
  );

  const results = useMemo<readonly Ranked<PickEntry>[]>(() => {
    if (mode === 'commands') return rankCommands(commandEntries, query, recentCommands);
    if (mode === 'help') return rankItems(helpEntries, query);
    if (!provider) return [];
    // While a newer query loads, the previous results stay visible above the loading row.
    // Providers rank their own results; the palette only highlights the matches.
    return asyncState.entries.map((item) => ({
      item,
      score: 0,
      ranges: fuzzyMatch(query, item.label)?.ranges ?? [],
    }));
  }, [
    mode,
    query,
    rankCommands,
    commandEntries,
    recentCommands,
    helpEntries,
    asyncState,
    provider,
  ]);

  // Results for another (mode, query) mean the current request is still running.
  const loading = provider !== undefined && asyncState.key !== asyncKey;
  const failed =
    provider !== undefined && asyncState.key === asyncKey && asyncState.status === 'error';

  const act = (id: string): void => {
    if (mode === 'help') {
      setValue(id === 'goto' ? '' : PALETTE_PREFIX[id as Exclude<PaletteMode, 'goto'>]);
      return;
    }
    onOpenChange(false);
    if (mode === 'commands') onRunCommand(id);
    else onPick?.(mode, id);
  };

  return (
    <PickSurface
      label={t('palette.label')}
      placeholder={t('palette.placeholder')}
      inputValue={value}
      onInputChange={setValue}
      results={results}
      grouped={mode === 'commands' && query === ''}
      isLoading={loading}
      emptyMessage={failed ? t('pick.error') : undefined}
      onAction={act}
    />
  );
}
