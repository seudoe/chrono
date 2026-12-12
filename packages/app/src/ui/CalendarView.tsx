import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { addDays, instantFromEpochMs, type Item, type PlainDate } from '@chrono/core';
import {
  CalendarToolbar,
  MonthGrid,
  ScheduleList,
  TimeGrid,
  YearView,
  rangeTitle,
  useI18n,
  visibleRange,
  type CalendarEntry,
} from '@chrono/ui-kit';
import { Button } from '@chrono/ui-kit';
import { api, unwrap } from './api.js';
import { ExtensionMenu } from './extensionUi.js';
import { t } from './i18n.js';
import { NameDialog } from './NameDialog.js';
import { attempt, notify } from './actions.js';
import { parseEntryId, toEntries } from './entries.js';
import { useDirectories, useWindow } from './queries.js';
import { useUi } from './store.js';
import { goBackToPage, revealView } from './layoutActions.js';
import { usePageTitle } from './pageTitle.js';
import { windowOf } from './time.js';
import type { Viewer } from './viewer.js';

const STEP_MS = 60_000;

/** The temporal an item gets when dragged to `[startMs, endMs)`; period items are not draggable. */
function movedTemporal(item: Item, startMs: number, endMs: number): Record<string, unknown> | null {
  const t = item.temporal;
  if (t.shape === 'moment')
    return { shape: 'moment', at: instantFromEpochMs(startMs), zone: t.zone };
  if (t.shape === 'interval') {
    return {
      shape: 'interval',
      start: instantFromEpochMs(startMs),
      startZone: t.startZone,
      end: instantFromEpochMs(Math.max(endMs, startMs + STEP_MS)),
      endZone: t.endZone,
    };
  }
  return null;
}

export function CalendarView({ viewer }: { readonly viewer: Viewer }): ReactNode {
  const ui = useUi();
  const { t: kt } = useI18n();
  const dirs = useDirectories().data;
  const [moveHint, setMoveHint] = useState<string | null>(null);
  const [savingView, setSavingView] = useState(false);
  const date = ui.date ?? viewer.today;
  const returnTitle = usePageTitle(ui.returnPage);
  const range = visibleRange(ui.view, date, viewer.weekStart, ui.nDays);
  // Month and year views fetch around the visible range; schedule fetches a month at a time.
  const win = useMemo(
    () => windowOf(range.start, range.days, viewer.zone),
    [range.start, range.days, viewer.zone],
  );
  const visibleDirs = useMemo(() => {
    if (ui.checked === null || dirs === undefined) return null;
    return dirs.every((d) => ui.checked?.has(String(d.id))) ? null : [...ui.checked];
  }, [ui.checked, dirs]);

  const result = useWindow(
    ui.checked === null
      ? null
      : {
          start: win.start,
          end: win.end,
          zone: viewer.zone,
          directoryIds: visibleDirs,
          weekStart: viewer.weekStart,
        },
  );
  const items = useMemo(
    () =>
      new Map(
        (result.data?.entries ?? []).map((e) => [
          e.series === undefined ? e.item.id : `${e.series.seriesId}@${e.series.recurrenceId}`,
          e.item,
        ]),
      ),
    [result.data],
  );
  const entries = useMemo(
    () =>
      result.data === undefined ? [] : toEntries(result.data.entries, dirs ?? [], viewer.zone),
    [result.data, dirs, viewer.zone],
  );

  const open = useCallback(
    (e: CalendarEntry): void => {
      const { itemId, recurrenceId } = parseEntryId(e.id);
      ui.select(itemId, recurrenceId);
    },
    [ui],
  );

  const create = (draft: Record<string, unknown>): void => {
    ui.set({ creating: { draft } });
    revealView('details');
  };

  const commit = (entry: CalendarEntry, startMs: number, endMs: number): void => {
    const { itemId, recurrenceId } = parseEntryId(entry.id);
    if (recurrenceId !== undefined) {
      notify({
        title: 'Recurring item',
        description: 'Open it to choose whether to change this one or the whole series.',
        tone: 'info',
      });
      return;
    }
    const item = items.get(entry.id);
    const temporal = item === undefined ? null : movedTemporal(item, startMs, endMs);
    if (temporal === null) return;
    void attempt(
      () =>
        unwrap(
          api.items.update({ id: itemId, changes: { temporal }, expectedRevision: item?.revision }),
        ),
      'Could not move',
    );
  };

  const label = rangeTitle(
    ui.view,
    date,
    viewer.weekStart,
    { locale: viewer.locale },
    kt,
    ui.nDays,
  );
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entries) {
      let d =
        e.kind === 'allDay'
          ? e.startDate
          : (new Date(e.startMs).toLocaleDateString('sv-SE', {
              timeZone: viewer.zone,
            }) as PlainDate);
      const last = e.kind === 'allDay' ? e.endDate : d;
      let guard = 0;
      while (guard++ < 400 && (d < last || guard === 1)) {
        m.set(d, (m.get(d) ?? 0) + 1);
        d = addDays(d, 1);
        if (e.kind !== 'allDay') break;
      }
    }
    return m;
  }, [entries, viewer.zone]);

  const selectedId = ui.selection.itemId ?? undefined;
  const body = ((): ReactNode => {
    switch (ui.view) {
      case 'month':
        return (
          <MonthGrid
            date={date}
            entries={entries}
            label={label}
            selectedId={selectedId}
            onOpenEntry={open}
            onOpenDay={(d) => {
              ui.set({ date: d, view: 'day' });
            }}
            onCreate={(d) => {
              create({
                temporal: {
                  shape: 'calendar_period',
                  startDate: d,
                  endDate: addDays(d, 1),
                  granularity: 'day',
                },
              });
            }}
            onNavigate={(d) => {
              ui.set({ date: d });
            }}
          />
        );
      case 'year':
        return (
          <YearView
            date={date}
            counts={counts}
            label={label}
            onOpenDay={(d) => {
              ui.set({ date: d, view: 'day' });
            }}
            onNavigate={(d) => {
              ui.set({ date: d });
            }}
          />
        );
      case 'schedule':
        return (
          <ScheduleList
            startDate={range.start}
            days={range.days}
            entries={entries}
            label={label}
            selectedId={selectedId}
            onOpenEntry={open}
          />
        );
      case 'day':
      case 'nday':
      case 'week':
        return (
          <TimeGrid
            startDate={range.start}
            days={range.days}
            entries={entries}
            label={label}
            selectedId={selectedId}
            defaultMinutes={60}
            onOpenEntry={open}
            onCreate={(r) => {
              create({
                temporal: {
                  shape: 'interval',
                  start: instantFromEpochMs(r.startMs),
                  startZone: viewer.zone,
                  end: instantFromEpochMs(r.endMs),
                  endZone: viewer.zone,
                },
              });
            }}
            onCreateAllDay={(d) => {
              create({
                temporal: {
                  shape: 'calendar_period',
                  startDate: d,
                  endDate: addDays(d, 1),
                  granularity: 'day',
                },
              });
            }}
            onMove={(e, r) => {
              commit(e, r.startMs, r.endMs);
            }}
            onResize={(e, r) => {
              commit(e, r.startMs, r.endMs);
            }}
            onRequestMove={(e) => {
              setMoveHint(e.title);
            }}
          />
        );
    }
  })();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', blockSize: '100%', minBlockSize: 0 }}>
      <CalendarToolbar
        view={ui.view}
        onViewChange={(v) => {
          ui.set({ view: v });
        }}
        date={date}
        onDateChange={(d) => {
          ui.set({ date: d });
        }}
        today={viewer.today}
        nDays={ui.nDays}
        onNDaysChange={(n) => {
          ui.set({ nDays: n });
        }}
        onCreate={() => {
          create({});
        }}
        savedViews={
          <>
            {ui.returnPage !== null && (
              <Button variant="secondary" icon="arrow-right" onPress={goBackToPage}>
                {t('page.backTo', { title: returnTitle })}
              </Button>
            )}
            <Button
              variant="secondary"
              onPress={() => {
                setSavingView(true);
              }}
            >
              {t('views.save')}
            </Button>
          </>
        }
      />
      <ExtensionMenu location="calendar/toolbar" />
      <NameDialog
        title={t('views.save')}
        label={t('views.name')}
        isOpen={savingView}
        onClose={() => {
          setSavingView(false);
        }}
        onSubmit={(name) => {
          setSavingView(false);
          void attempt(async () => {
            await unwrap(
              api.views.save({
                id: crypto.randomUUID(),
                name,
                view: ui.view,
                nDays: ui.nDays,
                directoryIds: visibleDirs,
                query: '',
              }),
            );
            notify({ title: t('views.saved', { name }), tone: 'success' });
          }, t('views.failed'));
        }}
      />
      {/* The only part of the window that scrolls for the calendar: the toolbar stays put. */}
      <div style={{ flex: 1, minBlockSize: 0, overflow: 'auto' }}>{body}</div>
      <span aria-live="polite" style={{ position: 'absolute', insetInlineStart: -9999 }}>
        {moveHint === null ? '' : `Move ${moveHint}: use the details panel to set a new time.`}
      </span>
    </div>
  );
}
