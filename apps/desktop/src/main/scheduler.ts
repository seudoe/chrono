/**
 * Alert scheduler (prompt 04 §7.1). Pure logic with injected effects so it can be tested with
 * fake timers: one timer to the next fire time, a one-minute drift check, a 48-hour horizon.
 */
export interface Fire {
  readonly fireAt: string;
  readonly itemId: string;
  readonly title: string;
  readonly dedupeKey: string;
  readonly persistent: boolean;
  readonly source: string;
  readonly missed: boolean;
}

export interface Delivery {
  /** Individual alerts, each possibly flagged `missed`. */
  readonly alerts: readonly Fire[];
  /** Alerts older than the grace period, collected into one summary. */
  readonly summary: readonly Fire[];
}

export interface SchedulerSettings {
  readonly quietHours: { enabled: boolean; start: string; end: string; allowCritical: boolean };
  readonly missedGraceMinutes: number;
  readonly pausedUntilMs: number;
}

export interface SchedulerDeps {
  readonly now: () => number;
  readonly zone: () => string;
  readonly settings: () => Promise<SchedulerSettings>;
  readonly upcoming: (q: {
    horizonHours: number;
    lookbackMinutes: number;
    zone: string;
  }) => Promise<readonly Fire[]>;
  /** Writes the dedupe rows; resolves to the keys that were new. */
  readonly markFired: (entries: readonly Fire[]) => Promise<ReadonlySet<string>>;
  readonly deliver: (d: Delivery) => void;
  readonly setTimer: (fn: () => void, ms: number) => unknown;
  readonly clearTimer: (t: unknown) => void;
}

export const DEFAULT_SETTINGS: SchedulerSettings = {
  quietHours: { enabled: false, start: '22:00', end: '07:00', allowCritical: false },
  missedGraceMinutes: 30,
  pausedUntilMs: 0,
};

const HORIZON_HOURS = 48;
const LOOKBACK_MINUTES = 24 * 60;

/** Minutes after midnight of `ms` in `zone`. */
export function minutesOfDay(ms: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const get = (t: string): number => Number(parts.find((p) => p.type === t)?.value ?? '0');
  return get('hour') * 60 + get('minute');
}

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':');
  return Number(h) * 60 + Number(m);
};

/** When quiet hours end, if `ms` falls inside them; otherwise `null`. */
export function quietUntil(
  ms: number,
  zone: string,
  q: SchedulerSettings['quietHours'],
): number | null {
  if (!q.enabled) return null;
  const start = toMinutes(q.start);
  const end = toMinutes(q.end);
  const now = minutesOfDay(ms, zone);
  const inside = start <= end ? now >= start && now < end : now >= start || now < end;
  if (!inside) return null;
  const wait = (end - now + 1440) % 1440;
  return ms + (wait === 0 ? 1440 : wait) * 60_000;
}

export class AlertScheduler {
  private timer: unknown;
  private drift: unknown;
  private running = false;
  private again = false;
  private stopped = false;

  constructor(private readonly deps: SchedulerDeps) {}

  start(): void {
    this.stopped = false;
    this.armDrift();
    void this.recompute();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== undefined) this.deps.clearTimer(this.timer);
    if (this.drift !== undefined) this.deps.clearTimer(this.drift);
  }

  /** Call on startup, relevant changes, settings change, resume, unlock, zone/time change. */
  async recompute(): Promise<void> {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.again = false;
        await this.pass();
      } while (this.wantsAnother());
    } finally {
      this.running = false;
    }
  }

  /** Read through a method: `again` is set by re-entrant calls while a pass is awaiting. */
  private wantsAnother(): boolean {
    return this.again && !this.stopped;
  }

  private armDrift(): void {
    this.drift = this.deps.setTimer(() => {
      void this.recompute();
      if (!this.stopped) this.armDrift();
    }, 60_000);
  }

  private async pass(): Promise<void> {
    const { deps } = this;
    if (this.timer !== undefined) deps.clearTimer(this.timer);
    this.timer = undefined;
    const settings = await deps.settings();
    const now = deps.now();
    const fires = await deps.upcoming({
      horizonHours: HORIZON_HOURS,
      lookbackMinutes: LOOKBACK_MINUTES,
      zone: deps.zone(),
    });
    const hold = this.holdUntil(now, settings);
    const due = fires.filter((f) => Date.parse(f.fireAt) <= now);
    const future = fires.filter((f) => Date.parse(f.fireAt) > now);

    let deliverable = due;
    let nextWake: number | null = null;
    if (hold !== null) {
      // Critical alerts may bypass quiet hours when allowed; everything else waits.
      const bypass =
        settings.pausedUntilMs > now || !settings.quietHours.allowCritical
          ? []
          : due.filter((f) => f.persistent);
      deliverable = bypass;
      nextWake = hold;
    }
    if (deliverable.length > 0) await this.fire(deliverable, now, settings);
    const next = future[0];
    if (next !== undefined) {
      const at = Date.parse(next.fireAt);
      nextWake = nextWake === null ? at : Math.min(nextWake, Math.max(at, hold ?? at));
    }
    if (nextWake !== null && !this.stopped) {
      this.timer = deps.setTimer(
        () => {
          void this.recompute();
        },
        Math.max(1000, nextWake - deps.now()),
      );
    }
  }

  private holdUntil(now: number, s: SchedulerSettings): number | null {
    const paused = s.pausedUntilMs > now ? s.pausedUntilMs : null;
    const quiet = quietUntil(now, this.deps.zone(), s.quietHours);
    if (paused === null) return quiet;
    return quiet === null ? paused : Math.max(paused, quiet);
  }

  private async fire(list: readonly Fire[], now: number, s: SchedulerSettings): Promise<void> {
    const fresh = await this.deps.markFired(list);
    const grace = s.missedGraceMinutes * 60_000;
    const alerts: Fire[] = [];
    const summary: Fire[] = [];
    for (const f of list) {
      if (!fresh.has(f.dedupeKey)) continue;
      const age = now - Date.parse(f.fireAt);
      if (age <= 60_000) alerts.push({ ...f, missed: false });
      else if (age <= grace) alerts.push({ ...f, missed: true });
      else summary.push({ ...f, missed: true });
    }
    if (alerts.length > 0 || summary.length > 0) this.deps.deliver({ alerts, summary });
  }
}
