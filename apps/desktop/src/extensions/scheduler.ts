/**
 * ExtScheduler (prompt 05 §8.3): runs the background jobs an extension declared in its manifest.
 * Pure timing logic with an injected clock and store, so it is tested without Electron. A job
 * missed while the app was closed runs once (coalesced), never in a burst; repeated failures back
 * off; jitter spreads many extensions so they do not wake together.
 */
export interface JobSpec {
  readonly id: string;
  readonly every: string;
  readonly jitter?: string | undefined;
  readonly requires: 'network' | 'none';
  readonly runOn: 'ac' | 'any';
}

export interface JobState {
  readonly nextRunAt: number;
  readonly failures: number;
  readonly lastRunAt: number | null;
}

export interface JobStore {
  get(extId: string, jobId: string): JobState | undefined;
  put(extId: string, jobId: string, state: JobState): void;
  remove(extId: string, jobId: string): void;
}

export function parseDuration(iso: string): number | undefined {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (m === null || iso === 'P' || iso === 'PT') return undefined;
  const ms =
    Number(m[1] ?? 0) * 86_400_000 +
    Number(m[2] ?? 0) * 3_600_000 +
    Number(m[3] ?? 0) * 60_000 +
    Number(m[4] ?? 0) * 1000;
  return ms > 0 ? ms : undefined;
}

export const MIN_INTERVAL_MS = 15 * 60_000;
export const MAX_BACKOFF_MS = 6 * 3_600_000;

export interface RunContext {
  readonly online: () => boolean;
  readonly onAc: () => boolean;
  readonly random: () => number;
  readonly clock: () => number;
}

export interface DueJob {
  readonly extensionId: string;
  readonly job: JobSpec;
  readonly scheduledFor: number;
  readonly missed: boolean;
}

export class ExtScheduler {
  constructor(
    private readonly store: JobStore,
    private readonly ctx: RunContext,
  ) {}

  private interval(job: JobSpec): number {
    return Math.max(parseDuration(job.every) ?? MIN_INTERVAL_MS, MIN_INTERVAL_MS);
  }

  private jitter(job: JobSpec): number {
    const j = job.jitter === undefined ? 0 : (parseDuration(job.jitter) ?? 0);
    return Math.floor(this.ctx.random() * j);
  }

  /** Makes sure every declared job has a state and drops jobs that are no longer declared. */
  sync(extId: string, jobs: readonly JobSpec[], previous: readonly string[] = []): void {
    const now = this.ctx.clock();
    const ids = new Set(jobs.map((j) => j.id));
    for (const old of previous) if (!ids.has(old)) this.store.remove(extId, old);
    for (const j of jobs) {
      if (this.store.get(extId, j.id) === undefined) {
        this.store.put(extId, j.id, {
          nextRunAt: now + this.interval(j) + this.jitter(j),
          failures: 0,
          lastRunAt: null,
        });
      }
    }
  }

  /** Jobs to run now. Marks them as started and schedules the next run from `now`. */
  due(extId: string, jobs: readonly JobSpec[]): DueJob[] {
    const now = this.ctx.clock();
    const out: DueJob[] = [];
    for (const j of jobs) {
      const st = this.store.get(extId, j.id);
      if (st === undefined || st.nextRunAt > now) continue;
      if (j.requires === 'network' && !this.ctx.online()) continue;
      if (j.runOn === 'ac' && !this.ctx.onAc()) continue;
      const every = this.interval(j);
      out.push({
        extensionId: extId,
        job: j,
        scheduledFor: st.nextRunAt,
        missed: now - st.nextRunAt > every,
      });
      // Coalesce: whatever was missed counts as one run; the next one is a full interval away.
      this.store.put(extId, j.id, {
        nextRunAt: now + every + this.jitter(j),
        failures: st.failures,
        lastRunAt: now,
      });
    }
    return out;
  }

  succeeded(extId: string, job: JobSpec): void {
    const st = this.store.get(extId, job.id);
    if (st === undefined || st.failures === 0) return;
    this.store.put(extId, job.id, { ...st, failures: 0 });
  }

  /** Backs off exponentially (interval × 2^failures, at most 6 h). */
  failed(extId: string, job: JobSpec): void {
    const st = this.store.get(extId, job.id);
    if (st === undefined) return;
    const failures = st.failures + 1;
    const delay = Math.min(this.interval(job) * 2 ** failures, MAX_BACKOFF_MS);
    this.store.put(extId, job.id, { ...st, failures, nextRunAt: this.ctx.clock() + delay });
  }

  /** The earliest time anything is due, for arming a single timer. */
  nextWake(extId: string, jobs: readonly JobSpec[]): number | undefined {
    let t: number | undefined;
    for (const j of jobs) {
      const st = this.store.get(extId, j.id);
      if (st !== undefined && (t === undefined || st.nextRunAt < t)) t = st.nextRunAt;
    }
    return t;
  }
}
