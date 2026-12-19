import { useEffect, useState, type ReactNode } from 'react';
import {
  instantFromEpochMs,
  instantToEpochMs,
  type Alert,
  type Directory,
  type DirectoryId,
  type Item,
  type ItemId,
  type ItemTemporal,
  type RecurrenceException,
} from '@synqroy/core';
import {
  Button,
  IconButton,
  InlineMessage,
  RecurrenceScopeDialog,
  type EditScope,
} from '@synqroy/ui-kit';
import { ExtensionFields, ExtensionMenu } from './extensionUi.js';
import { copyToEdit, ProviderLine } from './LockedDialog.js';
import { api, ApiError, unwrap } from './api.js';
import { attempt, deleteItems, notify } from './actions.js';
import { editorProblems, ItemEditor, type EditorValue } from './ItemEditor.js';
import { t } from './i18n.js';
import { markApplied, requestKey, startingValue } from './newDraft.js';
import { queryClient, useDirectories, useItem, useSettings } from './queries.js';
import { useUi } from './store.js';
import { ViewBox } from './viewBox.js';
import type { Viewer } from './viewer.js';

/** Drafts live in memory and in settings (`drafts.<id|new>`) so they survive restarts. */
const sessionDrafts = new Map<string, EditorValue>();
const draftKey = (id: string | null): string => `drafts.${id ?? 'new'}`;

const OVERRIDABLE = [
  'title',
  'description',
  'location',
  'temporal',
  'availability',
  'priority',
  'status',
  'tags',
] as const;

/** What only the extension may change on a locked item (core's `LOCKED_FIELDS`). */
const LOCKED = new Set(['title', 'description', 'location', 'url', 'temporal', 'recurrence']);

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function valueOf(item: Item, alerts: readonly Alert[]): EditorValue {
  return {
    title: item.title,
    semanticType: item.semanticType,
    status: item.status,
    priority: item.priority,
    availability: item.availability,
    temporal: item.temporal,
    recurrence: item.recurrence,
    location: item.location ?? '',
    url: item.url ?? '',
    description: item.description ?? '',
    tags: [...item.tags],
    directoryId: item.directoryId,
    alerts: [...alerts],
  };
}

export function defaultValue(
  viewer: Viewer,
  seed: Record<string, unknown>,
  now: number = Date.now(),
): EditorValue {
  const hour = 3_600_000;
  const start = Math.ceil(now / hour) * hour;
  const temporal = (seed.temporal as ItemTemporal | undefined) ?? {
    shape: 'interval',
    start: instantFromEpochMs(start),
    startZone: viewer.zone,
    end: instantFromEpochMs(start + hour),
    endZone: viewer.zone,
  };
  return {
    title: typeof seed.title === 'string' ? seed.title : '',
    semanticType: (seed.semanticType as EditorValue['semanticType'] | undefined) ?? 'event',
    status: (seed.status as EditorValue['status'] | undefined) ?? 'planned',
    priority: (seed.priority as EditorValue['priority'] | undefined) ?? 2,
    availability: (seed.availability as EditorValue['availability'] | undefined) ?? 'busy',
    temporal,
    recurrence: undefined,
    location: '',
    url: '',
    description: '',
    tags: Array.isArray(seed.tags) ? (seed.tags as string[]) : [],
    directoryId: (seed.directoryId as DirectoryId | null | undefined) ?? null,
    alerts: [],
  };
}

/** The editable fields as an items.update patch, plus the optional fields to clear. */
export function patchOf(v: EditorValue): { changes: Record<string, unknown>; remove: string[] } {
  const changes: Record<string, unknown> = {
    title: v.title.trim(),
    semanticType: v.semanticType,
    status: v.status,
    priority: v.priority,
    availability: v.availability,
    temporal: v.temporal,
    tags: v.tags,
    directoryId: v.directoryId,
  };
  const remove: string[] = [];
  const opt = (k: string, val: string): void => {
    if (val.trim() === '') remove.push(k);
    else changes[k] = val.trim();
  };
  opt('location', v.location);
  opt('url', v.url);
  opt('description', v.description);
  if (v.recurrence === undefined) remove.push('recurrence');
  else changes.recurrence = v.recurrence;
  return { changes, remove };
}

const startMsOf = (t0: ItemTemporal): number | null =>
  t0.shape === 'moment'
    ? instantToEpochMs(t0.at)
    : t0.shape === 'interval'
      ? instantToEpochMs(t0.start)
      : null;

/** Shifts a series' temporal by the delta between an occurrence's old and new temporal. */
export function shiftTemporal(
  series: ItemTemporal,
  from: ItemTemporal,
  to: ItemTemporal,
): ItemTemporal {
  const a = startMsOf(from);
  const b = startMsOf(to);
  if (series.shape === 'calendar_period' || a === null || b === null) return to;
  const delta = b - a;
  if (series.shape === 'moment') {
    return { ...series, at: instantFromEpochMs(instantToEpochMs(series.at) + delta) };
  }
  const durFrom = from.shape === 'interval' ? instantToEpochMs(from.end) - a : 0;
  const durTo = to.shape === 'interval' ? instantToEpochMs(to.end) - b : 0;
  const start = instantToEpochMs(series.start) + delta;
  const end = instantToEpochMs(series.end) + delta + (durTo - durFrom);
  return {
    ...series,
    start: instantFromEpochMs(start),
    end: instantFromEpochMs(end),
    ...(to.shape === 'interval' ? { startZone: to.startZone, endZone: to.endZone } : {}),
  };
}

function formatWhen(item: Item, viewer: Viewer): string {
  const t0 = item.temporal;
  const fmt = (ms: number, o: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat(viewer.locale, { timeZone: viewer.zone, ...o }).format(ms);
  const day: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
  const time: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
  if (t0.shape === 'calendar_period') return `${t0.startDate} – ${t0.endDate}`;
  if (t0.shape === 'moment') {
    const ms = instantToEpochMs(t0.at);
    return `${fmt(ms, day)}, ${fmt(ms, time)}`;
  }
  const s = instantToEpochMs(t0.start);
  const e = instantToEpochMs(t0.end);
  return fmt(s, day) === fmt(e, day)
    ? `${fmt(s, day)}, ${fmt(s, time)} – ${fmt(e, time)}`
    : `${fmt(s, day)} ${fmt(s, time)} – ${fmt(e, day)} ${fmt(e, time)}`;
}

/** The occurrence's own view of the series (overrides applied), read from cached window results. */
function occurrenceOf(seriesId: string, recurrenceId: string | undefined): Item | undefined {
  if (recurrenceId === undefined) return undefined;
  for (const [, data] of queryClient.getQueriesData<{
    entries: { item: Item; series?: { seriesId: string; recurrenceId: string } }[];
  }>({ queryKey: ['items', 'window'] })) {
    const hit = data?.entries.find(
      (e) => e.series?.seriesId === seriesId && e.series.recurrenceId === recurrenceId,
    );
    if (hit !== undefined) return hit.item;
  }
  return undefined;
}

/** The saved draft for a key, unless it was saved or discarded since. */
const discarded = new Set<string>();
function draftFor(
  k: string,
  settings: Record<string, unknown> | undefined,
): EditorValue | undefined {
  const mem = sessionDrafts.get(k);
  if (mem !== undefined) return mem;
  if (discarded.has(k)) return undefined;
  return (settings?.[k] as EditorValue | null | undefined) ?? undefined;
}
const clearDraft = (k: string): void => {
  sessionDrafts.delete(k);
  discarded.add(k);
  void api.settings.set({ key: k, value: null });
};

interface SessionProps {
  readonly viewer: Viewer;
  readonly initial: EditorValue;
  readonly itemId: string | null;
  readonly detail: ItemDetailLike | undefined;
  readonly base: Item | undefined;
  readonly seriesRecurrenceId: string | undefined;
  readonly dirs: readonly Directory[];
  readonly onDone: (id: string | null) => void;
}
interface ItemDetailLike {
  item: Item;
  alerts: Alert[];
  exceptions: RecurrenceException[];
}

/** One editing session: owns the value, the autosaved draft and the save flow. */
function EditSession(p: SessionProps): ReactNode {
  const { viewer, detail, base, itemId } = p;
  const [value, setValue] = useState<EditorValue>(p.initial);
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);
  const isNew = itemId === null;
  const k = draftKey(itemId);
  const isOccurrence = p.seriesRecurrenceId !== undefined && detail?.item.recurrence !== undefined;

  // Unsaved work survives view switches and restarts: debounce it into settings.
  useEffect(() => {
    discarded.delete(k);
    sessionDrafts.set(k, value);
    const handle = window.setTimeout(() => {
      void api.settings.set({ key: k, value });
    }, 600);
    return () => {
      window.clearTimeout(handle);
    };
  }, [value, k]);

  const syncAlerts = async (
    id: string,
    alerts: Alert[],
    before: readonly Alert[],
  ): Promise<void> => {
    if (same(alerts, before)) return;
    await unwrap(api.items.setAlerts({ id, alerts }));
  };

  const run = async (fn: () => Promise<string>): Promise<void> => {
    setSaving(true);
    setError(undefined);
    try {
      const id = await fn();
      clearDraft(k);
      notify({ title: t('editor.saved'), tone: 'success' });
      p.onDone(id);
    } catch (e) {
      // The editor stays open with the draft intact; the user can retry.
      setError(e instanceof ApiError ? e.message : t('editor.saveFailed'));
      setSaving(false);
    }
  };

  const saveNew = (v: EditorValue): Promise<void> =>
    run(async () => {
      const { changes, remove } = patchOf(v);
      for (const r of remove) Reflect.deleteProperty(changes, r);
      const item = await unwrap(api.items.create({ draft: changes }));
      await syncAlerts(item.id, v.alerts, []);
      return item.id;
    });

  const saveExisting = (v: EditorValue, scope: EditScope | 'plain'): Promise<void> =>
    run(async () => {
      if (detail === undefined) throw new Error('missing item');
      const { changes, remove } = patchOf(v);
      if (scope === 'this' && p.seriesRecurrenceId !== undefined && base !== undefined) {
        const before = valueOf(base, []);
        const diff: Record<string, unknown> = {};
        for (const f of OVERRIDABLE) {
          const text = f === 'description' || f === 'location';
          const next = text ? (changes[f] ?? '') : changes[f];
          const prev = text ? before[f] : before[f];
          if (!same(next, prev)) diff[f] = next;
        }
        if (Object.keys(diff).length > 0) {
          await unwrap(
            api.items.editOccurrence({
              seriesId: detail.item.id,
              recurrenceId: p.seriesRecurrenceId,
              changes: diff,
            }),
          );
        }
      } else {
        if (scope === 'all' && base !== undefined && !same(base.temporal, v.temporal)) {
          changes.temporal = shiftTemporal(detail.item.temporal, base.temporal, v.temporal);
        }
        const locked = detail.item.locked === true;
        if (locked) for (const f of LOCKED) Reflect.deleteProperty(changes, f);
        await unwrap(
          api.items.update({
            id: detail.item.id,
            changes,
            removeFields: locked ? remove.filter((f) => !LOCKED.has(f)) : remove,
            expectedRevision: detail.item.revision,
          }),
        );
        await syncAlerts(detail.item.id, v.alerts, detail.alerts);
      }
      return detail.item.id;
    });

  return (
    <>
      <ItemEditor
        value={value}
        onChange={setValue}
        onSave={() => {
          if (editorProblems(value).length > 0) return;
          if (isNew) void saveNew(value);
          else if (isOccurrence) setScopeOpen(true);
          else void saveExisting(value, 'plain');
        }}
        onCancel={() => {
          clearDraft(k);
          p.onDone(null);
        }}
        itemId={itemId as ItemId | null}
        directories={p.dirs}
        viewer={viewer}
        exceptions={detail?.exceptions ?? []}
        saving={saving}
        error={error}
        occurrence={isOccurrence}
        locked={detail?.item.locked === true}
        isNew={isNew}
      />
      <RecurrenceScopeDialog
        isOpen={scopeOpen}
        onOpenChange={setScopeOpen}
        isFirst
        exceptionsAfter={0}
        exceptionsTotal={detail?.exceptions.length ?? 0}
        onApply={(scope) => {
          setScopeOpen(false);
          void saveExisting(value, scope);
        }}
      />
    </>
  );
}

export function Details({ viewer }: { readonly viewer: Viewer }): ReactNode {
  const selection = useUi((s) => s.selection);
  const creating = useUi((s) => s.creating);
  const editing = useUi((s) => s.editing);
  const dirs = useDirectories().data;
  const settings = useSettings().data;
  const key = creating === null ? selection.itemId : null;
  const detail = useItem(key).data;
  const occurrence = occurrenceOf(key ?? '', selection.seriesRecurrenceId);
  const base = occurrence ?? detail?.item;
  const dirList: readonly Directory[] = dirs ?? [];

  const close = (): void => {
    useUi.getState().set({ selection: { itemId: null }, creating: null, editing: false });
  };
  const done = (id: string | null): void => {
    const s = useUi.getState();
    if (id === null) {
      s.set({ editing: false, creating: s.creating !== null ? null : null });
      if (s.creating !== null) s.set({ selection: { itemId: null } });
      return;
    }
    s.set({ editing: false, creating: null });
    s.select(id, selection.seriesRecurrenceId);
  };

  const savedDraft =
    creating === null && key !== null ? draftFor(draftKey(key), settings) : undefined;
  const sessionKey = creating !== null ? requestKey(creating) : key;
  useEffect(() => {
    if (creating !== null) markApplied(creating);
  }, [creating]);
  let initial: EditorValue | undefined;
  if (creating !== null)
    initial = startingValue(
      creating,
      defaultValue(viewer, creating.draft),
      draftFor(draftKey(null), settings),
    );
  else if (detail !== undefined && (editing || savedDraft !== undefined)) {
    initial = savedDraft ?? valueOf(base ?? detail.item, detail.alerts);
  }

  let title = t('details.title');
  let body: ReactNode;
  if (initial !== undefined && sessionKey !== null) {
    title = creating !== null ? t('details.newItem') : t('details.editItem');
    body = (
      <EditSession
        key={`${sessionKey}|${selection.seriesRecurrenceId ?? ''}`}
        viewer={viewer}
        initial={initial}
        itemId={creating !== null ? null : key}
        detail={detail}
        base={base}
        seriesRecurrenceId={selection.seriesRecurrenceId}
        dirs={dirList}
        onDone={done}
      />
    );
  } else if (detail === undefined) {
    body = <p style={{ padding: 12, opacity: 0.7 }}>{t('details.empty')}</p>;
  } else {
    const it = base ?? detail.item;
    body = (
      <div style={{ padding: 12, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>{it.title}</h2>
        <p style={{ margin: 0, opacity: 0.8 }}>
          {t('details.typeStatus', { type: it.semanticType, status: it.status })}
        </p>
        <p style={{ margin: 0 }}>{formatWhen(it, viewer)}</p>
        {detail.directoryPath !== null && (
          <p style={{ margin: 0, opacity: 0.8 }}>{detail.directoryPath}</p>
        )}
        {it.location !== undefined && <p style={{ margin: 0 }}>{it.location}</p>}
        {it.url !== undefined && (
          <Button
            variant="secondary"
            onPress={() => {
              void api.shell.openExternal({ url: it.url ?? '' });
            }}
          >
            {it.url}
          </Button>
        )}
        {it.description !== undefined && (
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{it.description}</p>
        )}
        {it.tags.length > 0 && <p style={{ margin: 0 }}>{it.tags.map((x) => `#${x}`).join(' ')}</p>}
        {detail.alerts.length > 0 && (
          <p style={{ margin: 0, opacity: 0.8 }}>
            {t('details.alerts', { count: detail.alerts.length })}
          </p>
        )}
        {detail.provider !== null && <ProviderLine provider={detail.provider} />}
        {detail.item.copyOf !== undefined && (
          <p style={{ margin: 0, opacity: 0.85 }}>
            {t('details.copyOf')}{' '}
            <button
              type="button"
              style={{ all: 'unset', cursor: 'pointer', textDecoration: 'underline' }}
              onClick={() => {
                useUi.getState().select(detail.item.copyOf?.id ?? '');
              }}
            >
              {detail.item.copyOf.title}
            </button>
          </p>
        )}
        {detail.item.hidden === true && (
          <InlineMessage tone="info">{t('details.hidden')}</InlineMessage>
        )}
        <ExtensionFields metadata={it.metadata} />
        <ExtensionMenu location="item/context" arg={detail.item.id} />
        {detail.item.deletedAt !== undefined && (
          <InlineMessage tone="warning">{t('details.inTrash')}</InlineMessage>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            variant="primary"
            onPress={() => {
              useUi
                .getState()
                .set(
                  detail.item.locked === true ? { lockedItem: detail.item.id } : { editing: true },
                );
            }}
          >
            {t('details.edit')}
          </Button>
          {detail.item.locked === true && (
            <>
              <Button
                variant="secondary"
                onPress={() => {
                  useUi.getState().set({ editing: true });
                }}
              >
                {t('details.editOwn')}
              </Button>
              <Button variant="secondary" onPress={() => void copyToEdit(detail.item.id)}>
                {t('locked.copy')}
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            onPress={() => {
              void attempt(async () => {
                await deleteItems([detail.item.id]);
                close();
              });
            }}
          >
            {t('details.delete')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <ViewBox
      title={title}
      actions={
        key === null && creating === null ? undefined : (
          <IconButton label={t('details.close')} icon="x" onPress={close} />
        )
      }
    >
      {body}
    </ViewBox>
  );
}
