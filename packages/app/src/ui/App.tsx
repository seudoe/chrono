import { CaptureTextDialog } from './CaptureTextDialog.js';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityBar,
  CommandPalette,
  AppShell,
  StatusBar,
  TitleBar,
  ToastRegion,
  type ActivityItem,
  type StatusItem,
} from '@chrono/ui-kit';
import { t } from './i18n.js';
import { api } from './api.js';
import { notify, toasts, undo } from './actions.js';
import { CalendarView } from './CalendarView.js';
import {
  pressed,
  setShortcutOverrides,
  shortcutOverrides,
  commandFor,
  COMMANDS,
  paletteCommands,
} from './commands.js';
import { SecondaryPane } from './SecondaryPane.js';
import { NotificationCentre } from './NotificationCentre.js';
import { FirstRun } from './FirstRun.js';
import { QuickAdd } from './QuickAdd.js';
import { SettingsNav } from './SettingsNav.js';
import { SettingsView } from './SettingsView.js';
import { SearchView } from './SearchView.js';
import { TrashView } from './TrashView.js';
import { Explorer } from './Explorer.js';
import { ExtensionsNav } from './ExtensionsNav.js';
import { ExtensionsView } from './ExtensionsView.js';
import {
  ExtensionPrompts,
  runExtensionCommand,
  useExtensionEvents,
  useExtensionUi,
} from './extensionUi.js';
import { ExtensionViews, viewKey } from './ExtensionViews.js';
import { persistable, useUi, type ActivityId, type PersistedUi, type UiState } from './store.js';
import { devHostProfile, installRequested } from './launch.js';
import DevPanel from './DevPanel.js';
import {
  keys,
  queryClient,
  useChangeEvents,
  useDirectories,
  useProfile,
  useSettings,
} from './queries.js';
import { useViewer } from './viewer.js';

/** `rgb(r, g, b)` / `rgba(...)` → `#rrggbb`; anything else falls back (Electron wants hex). */
function cssToHex(css: string, fallback: string): string {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css);
  if (m === null) return fallback;
  return `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
}

const ACTIVITIES: readonly ActivityItem[] = [
  { id: 'calendar', label: t('nav.calendar'), icon: 'calendar-days' },
  { id: 'search', label: t('nav.search'), icon: 'search' },
  { id: 'extensions', label: t('nav.extensions'), icon: 'puzzle' },
  ...(devHostProfile === null
    ? []
    : [{ id: 'devtools', label: t('nav.devtools'), icon: 'keyboard' } as const]),
  { id: 'settings', label: t('nav.settings'), icon: 'settings', group: 'bottom' },
];

/** Restores the saved layout once, then saves changes (debounced) back through `settings`. */
/** Impossible to mistake for the real calendar. */
const DEV_BANNER = {
  background: '#a2490b',
  color: '#ffffff',
  borderRadius: 4,
  padding: '2px 10px',
  whiteSpace: 'nowrap',
} as const;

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
            sectionHeights: saved.sectionHeights ?? {},
          }),
      checked,
      hydrated: true,
      // `chrono install` opens straight on the installer.
      ...(installRequested ? { activity: 'extensions' as const } : {}),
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
          'sectionHeights',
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

export function App(): ReactNode {
  useChangeEvents();
  useExtensionEvents();
  const extensions = useExtensionUi();
  usePersistedUi();
  useAutoCheckNewDirectories();
  const ui = useUi();
  const viewer = useViewer();
  const profile = useProfile().data;
  const dirs = useDirectories().data;
  const [order, setOrder] = useState<readonly string[]>(ACTIVITIES.map((a) => a.id));
  const [hidden, setHidden] = useState<readonly string[]>([]);

  useEffect(() => {
    const mac = api.platform === 'darwin';
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return;
      const palette =
        (mac ? e.metaKey : e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k'
          ? 'commands'
          : (mac ? e.metaKey : e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'p'
            ? 'commands'
            : undefined;
      if (palette !== undefined) {
        e.preventDefault();
        useUi.getState().set({ paletteOpen: true, paletteMode: palette });
        return;
      }
      const cmd = commandFor(e, mac);
      if (cmd !== undefined) {
        e.preventDefault();
        cmd.run({ zone: viewer.zone });
        return;
      }
      // Suggested keys from extensions never override the app's own, and need a modifier.
      const bound = extensions.keybindings.find((k) => pressed(e, k.key, mac));
      if (bound !== undefined) {
        e.preventDefault();
        runExtensionCommand(bound.extensionId, bound.command);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [viewer.zone, extensions.keybindings]);

  useEffect(
    () =>
      api.onEvent((e) => {
        if (e.type === 'quick-add') useUi.getState().set({ quickAddOpen: true });
        if (e.type === 'new-item') useUi.getState().set({ creating: { draft: {} } });
        if (e.type === 'notification') useUi.getState().set({ centreOpen: true });
        if (e.type === 'navigate' && e.payload === 'chrono://settings/account')
          useUi.getState().set({ activity: 'settings' });
        if (e.type === 'update-ready' && typeof e.payload === 'string')
          notify({ title: e.payload });
        if (e.type === 'open-item' && typeof e.payload === 'string') {
          useUi.getState().set({ activity: 'calendar' });
          useUi.getState().select(e.payload);
        }
      }),
    [],
  );

  const allSettings = useSettings().data;
  useEffect(() => {
    setShortcutOverrides(shortcutOverrides(allSettings ?? {}));
  }, [allSettings]);

  // Keep the native title bar and window background in step with the app theme.
  useEffect(() => {
    const sync = (): void => {
      const cs = getComputedStyle(document.body);
      const forced = document.documentElement.dataset.theme;
      const dark =
        forced === undefined
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
          : forced === 'dark';
      void api.window.setTheme({
        background: cssToHex(cs.backgroundColor, dark ? '#14161a' : '#ffffff'),
        foreground: cssToHex(cs.color, dark ? '#e6e8eb' : '#1f2328'),
        dark,
      });
    };
    const id = window.requestAnimationFrame(sync);
    return () => {
      window.cancelAnimationFrame(id);
    };
  }, [viewer.theme]);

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
        id: 'bell',
        text: t('status.notifications'),
        icon: 'bell',
        align: 'end',
        priority: 4,
        onPress: () => {
          useUi.getState().set({ centreOpen: true });
        },
      },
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
    for (const p of extensions.progress) {
      items.push({
        id: `progress/${p.extensionId}/${p.id}`,
        text: p.text,
        icon: 'loader',
        align: 'end',
        priority: 5,
      });
    }
    for (const s of extensions.statusItems) {
      const command = s.command;
      items.push({
        id: `${s.extensionId}/${s.id}`,
        text: s.text,
        tooltip: s.tooltip,
        align: 'end',
        priority: 1,
        ...(command === null
          ? {}
          : {
              onPress: () => {
                runExtensionCommand(s.extensionId, command);
              },
            }),
      });
    }
    return items;
  }, [viewer.zone, profile?.safeMode, extensions.statusItems, extensions.progress]);

  const mac = api.platform === 'darwin';
  const view = extensions.views.find((v) => viewKey(v) === ui.activity);
  const activities: readonly ActivityItem[] = [
    ...ACTIVITIES,
    ...extensions.views.map((v) => ({
      id: viewKey(v),
      label: v.badge === null ? v.title : `${v.title} (${String(v.badge)})`,
      icon: 'puzzle' as const,
    })),
  ];
  const builtin: ReactNode =
    // A sidebar view sits beside the calendar; so does a view that no longer exists.
    ui.activity === 'calendar' || ui.activity.startsWith('view:') ? (
      <CalendarView viewer={viewer} />
    ) : ui.activity === 'search' ? (
      ui.searchView === 'trash' ? (
        <TrashView />
      ) : (
        <SearchView viewer={viewer} />
      )
    ) : ui.activity === 'devtools' ? (
      <DevPanel />
    ) : ui.activity === 'settings' ? (
      <SettingsView />
    ) : (
      <ExtensionsView />
    );
  const main: ReactNode = (
    <>
      <div style={{ display: view?.location === 'main' ? 'none' : 'contents' }}>{builtin}</div>
      <ExtensionViews active={ui.activity} location="main" />
    </>
  );

  return (
    <>
      <AppShell
        titleBar={
          <TitleBar
            leading={
              devHostProfile === null ? (
                t('app.name')
              ) : (
                <strong role="status" style={DEV_BANNER}>
                  {t('app.devHost', { profile: devHostProfile })}
                </strong>
              )
            }
            insetStart={mac ? 78 : 0}
            insetEnd={mac ? 0 : 140}
          />
        }
        activityBar={
          <ActivityBar
            items={activities}
            order={[...order, ...activities.map((a) => a.id).filter((id) => !order.includes(id))]}
            hidden={hidden}
            onOrderChange={setOrder}
            onHiddenChange={setHidden}
            activeId={ui.activity}
            onActivate={(id) => {
              const next = id as ActivityId;
              const own =
                next === 'settings' ||
                next === 'extensions' ||
                next === 'devtools' ||
                next.startsWith('view:');
              useUi.getState().set({ activity: own ? next : 'calendar' });
            }}
          />
        }
        sidebar={
          <>
            {ui.activity === 'settings' ? (
              <SettingsNav />
            ) : ui.activity === 'extensions' ? (
              <ExtensionsNav />
            ) : dirs === undefined || view?.location === 'sidebar' ? null : (
              <Explorer viewer={viewer} />
            )}
            <ExtensionViews active={ui.activity} location="sidebar" />
          </>
        }
        secondarySidebar={
          ui.activity === 'settings' ||
          ui.activity === 'extensions' ||
          ui.activity === 'devtools' ? null : (
            <SecondaryPane viewer={viewer} />
          )
        }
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
      <QuickAdd viewer={viewer} />
      <NotificationCentre />
      <CaptureTextDialog />
      <FirstRun />
      <ExtensionPrompts />
      <CommandPalette
        isOpen={ui.paletteOpen}
        onOpenChange={(o) => {
          useUi.getState().set({ paletteOpen: o });
        }}
        initialValue=">"
        commands={[
          ...paletteCommands(),
          ...extensions.commands.map((c) => ({
            id: `ext:${c.extensionId}:${c.id}`,
            label: c.title,
            category: t('nav.extensions'),
          })),
        ]}
        onRunCommand={(id) => {
          useUi.getState().set({ paletteOpen: false });
          const [kind, extensionId, command] = id.split(':');
          if (kind === 'ext' && extensionId !== undefined && command !== undefined) {
            runExtensionCommand(extensionId, command);
          } else COMMANDS.find((c) => c.id === id)?.run({ zone: viewer.zone });
        }}
        searchItems={async (q, signal) => {
          if (q.trim() === '') return [];
          const r = await api.search.query({ text: q, limit: 20, zone: viewer.zone });
          if (signal.aborted || !r.ok) return [];
          return r.value.map((h) => ({
            id: h.item.id,
            label: h.item.title,
            ...(h.directoryPath === null ? {} : { description: h.directoryPath }),
          }));
        }}
        onPick={(mode, id) => {
          useUi.getState().set({ paletteOpen: false });
          if (mode === 'goto') useUi.getState().select(id);
        }}
      />
      <ToastRegion queue={toasts} />
    </>
  );
}
