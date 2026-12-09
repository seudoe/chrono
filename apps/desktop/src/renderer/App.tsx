import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityBar,
  AppShell,
  Button,
  SidebarView,
  StatusBar,
  TitleBar,
  ToastRegion,
  type ActivityItem,
  type StatusItem,
} from '@chrono/ui-kit';
import { t } from './i18n.js';
import { api } from './api.js';
import { toasts, undo } from './actions.js';
import { CalendarView } from './CalendarView.js';
import { Explorer } from './Explorer.js';
import { persistable, useUi, type ActivityId, type PersistedUi, type UiState } from './store.js';
import {
  keys,
  queryClient,
  useChangeEvents,
  useDirectories,
  useItem,
  useProfile,
  useSettings,
} from './queries.js';
import { useViewer } from './viewer.js';

const ACTIVITIES: readonly ActivityItem[] = [
  { id: 'calendar', label: t('nav.calendar'), icon: 'calendar-days' },
  { id: 'search', label: t('nav.search'), icon: 'search' },
  { id: 'extensions', label: t('nav.extensions'), icon: 'puzzle' },
  { id: 'settings', label: t('nav.settings'), icon: 'settings', group: 'bottom' },
];

/** Restores the saved layout once, then saves changes (debounced) back through `settings`. */
function usePersistedUi(): void {
  const settings = useSettings().data;
  const dirs = useDirectories().data;
  const hydrated = useUi((s) => s.hydrated);
  useEffect(() => {
    if (hydrated || settings === undefined || dirs === undefined) return;
    const saved = settings['ui.state'] as PersistedUi | undefined;
    const known = new Set(dirs.map((d) => String(d.id)));
    const off = new Set(saved?.unchecked ?? []);
    const checked = new Set([...known].filter((id) => !off.has(id)));
    useUi.getState().set({
      ...(saved === undefined
        ? {}
        : {
            activity: saved.activity,
            sidebar: saved.sidebar,
            secondary: saved.secondary,
            view: saved.view,
            nDays: saved.nDays,
            expanded: new Set(saved.expanded),
          }),
      checked,
      hydrated: true,
    });
  }, [hydrated, settings, dirs]);

  const timer = useRef<number | undefined>(undefined);
  useEffect(
    () =>
      useUi.subscribe((state, prev) => {
        if (!state.hydrated) return;
        const watched: (keyof UiState)[] = [
          'activity',
          'sidebar',
          'secondary',
          'view',
          'nDays',
          'checked',
          'expanded',
        ];
        if (watched.every((k) => state[k] === prev[k])) return;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          void api.settings.set({
            key: 'ui.state',
            value: persistable(
              useUi.getState(),
              (queryClient.getQueryData<readonly { id: string }[]>(keys.directories) ?? []).map(
                (d) => d.id,
              ),
            ),
          });
        }, 500);
      }),
    [],
  );
}

/** A directory the viewer has never seen starts visible (its checkbox is on). */
function useAutoCheckNewDirectories(): void {
  const dirs = useDirectories().data;
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (dirs === undefined || !useUi.getState().hydrated) return;
    const ids = dirs.map((d) => String(d.id));
    const prev = known.current;
    known.current = new Set(ids);
    if (prev === null) return;
    const fresh = ids.filter((id) => !prev.has(id));
    const checked = useUi.getState().checked;
    if (fresh.length > 0 && checked !== null)
      useUi.getState().set({ checked: new Set([...checked, ...fresh]) });
  }, [dirs]);
  const hydrated = useUi((s) => s.hydrated);
  useEffect(() => {
    if (hydrated && dirs !== undefined && known.current === null)
      known.current = new Set(dirs.map((d) => String(d.id)));
  }, [hydrated, dirs]);
}

function DetailsPanel(): ReactNode {
  const { selection, creating } = useUi();
  const item = useItem(selection.itemId).data;
  return (
    <SidebarView title={t('details.title')}>
      <div style={{ padding: 12, fontSize: 13 }}>
        {creating !== null && <p>{t('details.creating')}</p>}
        {creating === null && item === undefined && (
          <p style={{ opacity: 0.7 }}>{t('details.empty')}</p>
        )}
        {creating === null && item !== undefined && (
          <>
            <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>{item.item.title}</h2>
            <p style={{ margin: 0, opacity: 0.8 }}>
              {t('details.typeStatus', { type: item.item.semanticType, status: item.item.status })}
            </p>
            {item.item.description !== undefined && <p>{item.item.description}</p>}
          </>
        )}
        <div style={{ marginBlockStart: 12 }}>
          <Button
            onPress={() => {
              useUi.getState().set({ selection: { itemId: null }, creating: null });
            }}
          >
            {t('details.close')}
          </Button>
        </div>
      </div>
    </SidebarView>
  );
}

export function App(): ReactNode {
  useChangeEvents();
  usePersistedUi();
  useAutoCheckNewDirectories();
  const ui = useUi();
  const viewer = useViewer();
  const profile = useProfile().data;
  const dirs = useDirectories().data;
  const [order, setOrder] = useState<readonly string[]>(ACTIVITIES.map((a) => a.id));
  const [hidden, setHidden] = useState<readonly string[]>([]);

  useEffect(
    () =>
      api.onEvent((e) => {
        if (e.type === 'quick-add') useUi.getState().set({ quickAddOpen: true });
        if (e.type === 'new-item') useUi.getState().set({ creating: { draft: {} } });
      }),
    [],
  );

  const status = useMemo((): StatusItem[] => {
    const items: StatusItem[] = [
      {
        id: 'saved',
        text: t('status.saved'),
        icon: 'circle-check',
        align: 'start',
        priority: 10,
        tooltip: t('status.savedTip'),
      },
      { id: 'zone', text: viewer.zone, icon: 'clock', align: 'end', priority: 5 },
      {
        id: 'undo',
        text: t('status.undo'),
        icon: 'undo',
        align: 'end',
        priority: 3,
        onPress: () => void undo(),
      },
    ];
    if (profile?.safeMode === true)
      items.unshift({
        id: 'safe',
        text: t('status.safeMode'),
        icon: 'triangle-alert',
        align: 'start',
        priority: 20,
      });
    return items;
  }, [viewer.zone, profile?.safeMode]);

  const mac = api.platform === 'darwin';
  const main: ReactNode =
    ui.activity === 'calendar' ? (
      <CalendarView viewer={viewer} />
    ) : (
      <div style={{ padding: 24 }}>
        <h1 style={{ fontSize: 18 }}>{t(`nav.${ui.activity}`)}</h1>
        <p style={{ opacity: 0.7 }}>{t('nav.comingSoon')}</p>
      </div>
    );

  return (
    <>
      <AppShell
        titleBar={
          <TitleBar leading={t('app.name')} insetStart={mac ? 78 : 0} insetEnd={mac ? 0 : 140} />
        }
        activityBar={
          <ActivityBar
            items={ACTIVITIES}
            order={order}
            hidden={hidden}
            onOrderChange={setOrder}
            onHiddenChange={setHidden}
            activeId={ui.activity}
            onActivate={(id) => {
              const next = id as ActivityId;
              useUi.getState().set({
                activity: next === 'settings' || next === 'extensions' ? next : 'calendar',
              });
            }}
          />
        }
        sidebar={dirs === undefined ? null : <Explorer viewer={viewer} />}
        secondarySidebar={<DetailsPanel />}
        statusBar={<StatusBar items={status} />}
        sidebarState={ui.sidebar}
        onSidebarStateChange={(s) => {
          useUi.getState().set({ sidebar: s });
        }}
        secondaryState={ui.secondary}
        onSecondaryStateChange={(s) => {
          useUi.getState().set({ secondary: s });
        }}
        focusMode={ui.focusMode}
        mainLabel={t('nav.calendar')}
      >
        {main}
      </AppShell>
      <ToastRegion queue={toasts} />
    </>
  );
}
