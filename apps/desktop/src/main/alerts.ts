/** Wires the scheduler to the data service, `powerMonitor` and OS notifications (prompt 04 §7). */
import { Notification, powerMonitor } from 'electron';
import type { ChangeBatchDto } from '@chrono/app/ipc/contract';
import type { DataClient } from './dataClient.js';
import {
  AlertScheduler,
  DEFAULT_SETTINGS,
  type Delivery,
  type Fire,
  type SchedulerSettings,
} from '@chrono/app/control/scheduler';

export interface AlertsHost {
  readonly data: DataClient;
  readonly zone: () => string;
  /** Show the window and open the item (Details). */
  readonly openItem: (id: string) => void;
  /** Show the window on the notification centre. */
  readonly openCentre: () => void;
}

/** Entity types whose change can alter a fire time. */
const RELEVANT = new Set(['item', 'alert', 'exception', 'recurrence_exception', 'settings']);

export interface AlertsController {
  readonly onChange: (batch: ChangeBatchDto) => void;
  readonly recompute: () => void;
  readonly pauseFor: (ms: number) => void;
  readonly stop: () => void;
}

function readSettings(all: Record<string, unknown>, pausedUntilMs: number): SchedulerSettings {
  const q = all['alerts.quietHours'] as Partial<SchedulerSettings['quietHours']> | undefined;
  const grace = all['alerts.missedGraceMinutes'];
  return {
    quietHours: { ...DEFAULT_SETTINGS.quietHours, ...(q ?? {}) },
    missedGraceMinutes: typeof grace === 'number' ? grace : DEFAULT_SETTINGS.missedGraceMinutes,
    pausedUntilMs,
  };
}

export function startAlerts(host: AlertsHost): AlertsController {
  let pausedUntilMs = 0;

  const show = (title: string, body: string, itemId: string | null): void => {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, silent: false });
    n.on('click', () => {
      if (itemId !== null) host.openItem(itemId);
      else host.openCentre();
    });
    n.show();
  };

  const deliver = (d: Delivery): void => {
    for (const f of d.alerts) show(f.missed ? `${f.title} (missed)` : f.title, when(f), f.itemId);
    if (d.summary.length > 0)
      show(`You missed ${String(d.summary.length)} alerts`, 'Open the notification centre.', null);
  };

  const sched = new AlertScheduler({
    now: () => Date.now(),
    zone: host.zone,
    settings: async () => {
      const r = await host.data.call('settings.getAll', {});
      return readSettings(r.ok ? (r.value as Record<string, unknown>) : {}, pausedUntilMs);
    },
    upcoming: async (q) => {
      const r = await host.data.call('alerts.upcoming', q);
      return r.ok ? (r.value as Fire[]) : [];
    },
    markFired: async (entries) => {
      const r = await host.data.call('alerts.markFired', {
        entries: entries.map((e) => ({
          dedupeKey: e.dedupeKey,
          itemId: e.itemId,
          title: e.title,
          fireAt: e.fireAt,
          missed: e.missed,
        })),
      });
      return new Set(r.ok ? (r.value as { fresh: string[] }).fresh : []);
    },
    deliver,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => {
      clearTimeout(t as NodeJS.Timeout);
    },
  });

  const recompute = (): void => {
    void sched.recompute();
  };
  powerMonitor.on('resume', recompute);
  powerMonitor.on('unlock-screen', recompute);
  sched.start();

  return {
    onChange: (batch) => {
      if (batch.entities.some((e) => RELEVANT.has(e.type))) recompute();
    },
    recompute,
    pauseFor: (ms) => {
      pausedUntilMs = ms <= 0 ? 0 : Date.now() + ms;
      recompute();
    },
    stop: () => {
      sched.stop();
      powerMonitor.off('resume', recompute);
      powerMonitor.off('unlock-screen', recompute);
    },
  };
}

function when(f: Fire): string {
  return new Date(f.fireAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}
