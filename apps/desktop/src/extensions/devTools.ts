/**
 * What a development window adds for the person writing the extension: a log of every call and
 * message, and a switch for the network (mocks, offline, delay). Never created in a normal window.
 */
import { loadMocks, mockResolver, mockTransport, type NetworkMock } from '@kalends/host/mocks';
import type { Resolver, Transport } from '@kalends/host/network';
import type { DevEntryDto, DevStateDto } from '@kalends/app/ipc/contract';

const MAX_ENTRIES = 500;
const MAX_DETAIL = 2000;
/** More than this many calls of one method within a second is a loop that should be a batch. */
const LOOP_CALLS = 20;

const hostOf = (pattern: string): string | undefined =>
  URL.parse(pattern.replaceAll('*', 'x'))?.hostname;

export class DevTools {
  private readonly entries: DevEntryDto[] = [];
  private seq = 0;
  private readonly recent = new Map<string, number[]>();
  private readonly warnings = new Map<string, string>();
  private offline = false;
  private delayMs = 0;
  private mocks: ReturnType<typeof loadMocks> = [];

  constructor(private readonly now: () => number = Date.now) {}

  add(entry: Omit<DevEntryDto, 'seq' | 'at' | 'detail'> & { detail?: unknown }): void {
    const at = this.now();
    const detail =
      entry.detail === undefined
        ? ''
        : typeof entry.detail === 'string'
          ? entry.detail
          : JSON.stringify(entry.detail);
    this.entries.push({ ...entry, seq: ++this.seq, at, detail: detail.slice(0, MAX_DETAIL) });
    if (this.entries.length > MAX_ENTRIES) this.entries.shift();
    if (entry.kind === 'call') this.watch(entry.extensionId, entry.method, at);
  }

  private watch(extensionId: string, method: string, at: number): void {
    const key = `${extensionId} ${method}`;
    const times = (this.recent.get(key) ?? []).filter((t) => at - t < 1000);
    times.push(at);
    this.recent.set(key, times);
    if (times.length > LOOP_CALLS) {
      this.warnings.set(
        key,
        `${extensionId} called ${method} more than ${String(LOOP_CALLS)} times in a second. Send them in one batch.`,
      );
    }
  }

  setNetwork(change: {
    offline?: boolean | undefined;
    delayMs?: number | undefined;
    /** A folder or file of mocks, or `null` to use the real network. */
    mocks?: string | readonly NetworkMock[] | null | undefined;
  }): void {
    if (change.mocks !== undefined) {
      this.mocks = change.mocks === null ? [] : loadMocks(change.mocks);
    }
    this.offline = change.offline ?? this.offline;
    this.delayMs = change.delayMs ?? this.delayMs;
  }

  /** Mocked requests are answered here; the rest go to the real network. */
  transport(real: Transport): Transport {
    const mocked = mockTransport(() => this.mocks, real);
    return async (request) => {
      if (this.delayMs > 0) {
        await new Promise((r) => setTimeout(r, this.delayMs));
        request.signal.throwIfAborted();
      }
      if (this.offline) throw new Error('offline');
      return mocked(request);
    };
  }

  /** A mocked host needs no real address, so tests run without a network. */
  resolver(real: Resolver): Resolver {
    return (hostname) =>
      this.mocks.some((m) => hostOf(m.url) === hostname) ? mockResolver(hostname) : real(hostname);
  }

  state(since: number): DevStateDto {
    return {
      entries: this.entries.filter((e) => e.seq > since),
      warnings: [...this.warnings.values()],
      network: { offline: this.offline, delayMs: this.delayMs, mocks: this.mocks.length },
    };
  }

  clear(): void {
    this.entries.length = 0;
    this.warnings.clear();
    this.recent.clear();
  }
}
