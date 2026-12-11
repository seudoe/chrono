/** Reminders: the scheduler wired to the data service. Each app says how to show one. */
import type { ChangeBatchDto } from '../ipc/contract.js';
import type { IpcResult } from '../ipc/define.js';
import {
  AlertScheduler,
  DEFAULT_SETTINGS,
  type Delivery,
  type Fire,
  type SchedulerSettings,
} from './scheduler.js';

export interface AlertsHost {
  readonly data: { call(channel: string, params: unknown): Promise<IpcResult<unknown>> };
  readonly zone: () => string;
  /** Shows one notification. `itemId` is null for the summary of missed ones. */
  readonly show: (title: string, body: string, itemId: string | null) => void;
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

const when = (f: Fire): string =>
  new Date(f.fireAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export function startAlerts(host: AlertsHost): AlertsController {
  let pausedUntilMs = 0;

  const deliver = (d: Delivery): void => {
    for (const f of d.alerts) {
      host.show(f.missed ? `${f.title} (missed)` : f.title, when(f), f.itemId);
    }
    if (d.summary.length > 0) {
      host.show(
        `You missed ${String(d.summary.length)} alerts`,
        'Open the notification centre.',
        null,
      );
    }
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
      clearTimeout(t as ReturnType<typeof setTimeout>);
    },
  });

  const recompute = (): void => {
    void sched.recompute();
  };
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
    },
  };
}
