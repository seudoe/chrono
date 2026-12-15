import { utilityProcess, type UtilityProcess } from 'electron';
import type { ChangeBatchDto } from '@kalends/app/ipc/contract';
import type { IpcResult } from '@kalends/app/ipc/define';

interface Pending {
  readonly resolve: (r: IpcResult<unknown>) => void;
  readonly timer: NodeJS.Timeout;
}

type Incoming =
  | { type: 'ready' }
  | { type: 'fatal'; message: string }
  | { type: 'change'; batch: ChangeBatchDto }
  | { type: 'result'; id: number; result: IpcResult<unknown> };

export interface DataClientOptions {
  readonly entry: string;
  readonly init: {
    readonly dir: string;
    readonly appVersion: string;
    readonly platform: string;
    readonly systemZone: string;
    readonly safeMode: boolean;
  };
  readonly onChange: (b: ChangeBatchDto) => void;
  /** The service stopped for good (3 restarts in 5 minutes) or could not open the database. */
  readonly onFatal: (message: string) => void;
}

const CALL_TIMEOUT_MS = 60_000;
const unavailable = (message: string): IpcResult<never> => ({
  ok: false,
  error: { code: 'INTERNAL', message },
});

/** Supervises the data-service utility process and turns its messages into promises. */
export class DataClient {
  private proc: UtilityProcess | undefined;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private ready: Promise<void> = Promise.resolve();
  private crashes: number[] = [];
  private stopping = false;

  constructor(private readonly opts: DataClientOptions) {}

  start(): Promise<void> {
    this.ready = new Promise<void>((resolve, reject) => {
      const proc = utilityProcess.fork(this.opts.entry, [], {
        serviceName: 'kalends-data',
        stdio: 'pipe',
      });
      this.proc = proc;
      proc.stderr?.on('data', (d: Buffer) => {
        process.stderr.write(`[data] ${d.toString().trim()}
`);
      });
      proc.on('message', (m: Incoming) => {
        if (m.type === 'ready') resolve();
        else if (m.type === 'fatal') {
          reject(new Error(m.message));
          this.opts.onFatal(m.message);
        } else if (m.type === 'change') this.opts.onChange(m.batch);
        else {
          const p = this.pending.get(m.id);
          if (p !== undefined) {
            clearTimeout(p.timer);
            this.pending.delete(m.id);
            p.resolve(m.result);
          }
        }
      });
      proc.on('exit', (code) => {
        this.failAll();
        if (this.stopping || code === 0) return;
        const now = Date.now();
        this.crashes = [...this.crashes.filter((t) => now - t < 300_000), now];
        if (this.crashes.length <= 3) void this.start().catch(() => undefined);
        else this.opts.onFatal('The data service keeps stopping.');
      });
      proc.postMessage({ type: 'init', ...this.opts.init });
    });
    this.ready.catch(() => undefined);
    return this.ready;
  }

  private failAll(): void {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.resolve(unavailable('The data service restarted. Try again.'));
      this.pending.delete(id);
    }
  }

  async call(channel: string, params: unknown): Promise<IpcResult<unknown>> {
    try {
      await this.ready;
    } catch {
      return unavailable('The data service is not available.');
    }
    const proc = this.proc;
    if (proc === undefined) return unavailable('The data service is not running.');
    return new Promise<IpcResult<unknown>>((resolve) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(unavailable('The request took too long.'));
      }, CALL_TIMEOUT_MS);
      this.pending.set(id, { resolve, timer });
      proc.postMessage({ type: 'call', id, channel, params });
    });
  }

  stop(): void {
    this.stopping = true;
    this.proc?.postMessage({ type: 'shutdown' });
  }
}
