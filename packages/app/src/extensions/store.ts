/**
 * The app's side of the marketplace (prompt 12 §5). A download is only offered or installed after
 * its hash and the server's signature agree, and the server's key is remembered from first use.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ApiClient } from '@kalends/api-client';
import { domainError, err, ok, type Result } from '@kalends/core';
import type { PendingInstallDto, StoreStatusDto } from '../ipc/contract.js';
import type { ExtensionManager } from './manager.js';

const EVERY_MS = 6 * 3_600_000;
const RETRY_MS = 5 * 60_000;
const KEYS_FILE = 'market-keys.json';

export interface StoreDeps {
  readonly manager: ExtensionManager;
  readonly root: string;
  /** Undefined while signed out. */
  readonly server: () => ApiClient | undefined;
  readonly clock: () => number;
  /** Starts the new version of an extension that was just updated. */
  readonly updated: (id: string) => void;
  /** A notification in the extension's name. */
  readonly tell: (id: string, body: string) => void;
  readonly changed: () => void;
}

interface Signed {
  readonly version: string;
  readonly sha256: string;
  readonly signature: string;
}

const fail = (message: string): Result<never> => err(domainError('VALIDATION_FAILED', message));

export class ExtensionStore {
  /** Updates that need the person's agreement, by extension. */
  private readonly waiting = new Map<string, string>();
  private readonly revoked = new Map<string, string>();
  /** Staged installs that came from the store, by consent token. */
  private readonly staged = new Map<string, string>();
  private checkedAt: number | null = null;
  private nextAt = 0;
  private running: Promise<void> | undefined;

  constructor(private readonly deps: StoreDeps) {}

  /** The signed-in server. */
  api(): ApiClient {
    const api = this.deps.server();
    if (api === undefined) throw new Error('Sign in to use the extension store.');
    return api;
  }

  status(): StoreStatusDto {
    return {
      signedIn: this.deps.server() !== undefined,
      checkedAt: this.checkedAt,
      waiting: [...this.waiting].map(([id, version]) => ({ id, version })),
      // Not for a copy that has since gone back to a version that is still fine.
      revoked: [...this.revoked]
        .filter(([id]) =>
          this.deps.manager.copies().some((c) => c.id === id && c.status === 'revoked'),
        )
        .map(([id, reason]) => ({ id, reason })),
    };
  }

  private async serverKey(api: ApiClient): Promise<string> {
    const file = join(this.deps.root, KEYS_FILE);
    const text = await readFile(file, 'utf8').catch(() => '{}');
    const known = JSON.parse(text) as Record<string, string>;
    const kept = known[api.baseUrl];
    if (kept !== undefined) return kept;
    const { publicKey } = await api.marketKey();
    await mkdir(this.deps.root, { recursive: true });
    await writeFile(file, JSON.stringify({ ...known, [api.baseUrl]: publicKey }));
    return publicKey;
  }

  /** The package of a published version, refused unless it is exactly what was approved. */
  private async download(api: ApiClient, id: string, v: Signed): Promise<Result<Buffer>> {
    const data = Buffer.from(await api.marketPackage(id, v.version));
    if (createHash('sha256').update(data).digest('hex') !== v.sha256) {
      return fail('The download does not match the approved package.');
    }
    const key = await crypto.subtle.importKey(
      'spki',
      new Uint8Array(Buffer.from(await this.serverKey(api), 'base64')),
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const genuine = await crypto.subtle.verify(
      { name: 'Ed25519' },
      key,
      new Uint8Array(Buffer.from(v.signature, 'base64')),
      new TextEncoder().encode(`${id}\n${v.version}\n${v.sha256}`),
    );
    return genuine ? ok(data) : fail('The package is not signed by this marketplace.');
  }

  /** Downloads the latest version and parks it for the usual consent screen. */
  async stage(id: string): Promise<Result<PendingInstallDto>> {
    const api = this.api();
    const detail = await api.marketDetail(id);
    const data = await this.download(api, id, detail);
    if (!data.ok) return data;
    const pending = await this.deps.manager.stage({
      kind: 'zip',
      data: data.value,
      fromStore: true,
    });
    if (!pending.ok) return pending;
    if (pending.value.id !== id || pending.value.version !== detail.version) {
      this.deps.manager.cancel(pending.value.token);
      return fail('The package is not the extension that was asked for.');
    }
    this.staged.set(pending.value.token, id);
    return pending;
  }

  /** Called after any install; counts the ones that came from the store. */
  installed(token: string, id: string): void {
    this.waiting.delete(id);
    this.revoked.delete(id);
    if (!this.staged.delete(token)) return;
    void this.deps
      .server()
      ?.marketInstalled(id)
      .catch(() => undefined);
  }

  /** Checks when it is time to; does nothing while signed out. */
  maybeCheck(): void {
    if (this.deps.server() === undefined || this.deps.clock() < this.nextAt) return;
    void this.check().catch(() => undefined);
  }

  check(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async run(): Promise<void> {
    this.nextAt = this.deps.clock() + RETRY_MS;
    const api = this.api();
    const copies = this.deps.manager.copies();
    const updates = copies.length === 0 ? [] : await api.marketUpdates(copies);
    for (const u of updates) {
      const copy = copies.find((c) => c.id === u.id);
      if (copy === undefined) continue;
      // Taken back first, so the old code stops even if fetching the new one fails.
      if (u.revoked !== null) {
        if (copy.status !== 'revoked') {
          await this.deps.manager.revoke(u.id);
          this.deps.tell(u.id, `Turned off by the marketplace: ${u.revoked}`);
        }
        this.revoked.set(u.id, u.revoked);
      }
      if (u.latest === null || !(await this.deps.manager.isNewer(u.id, u.latest.version))) continue;
      const data = await this.download(api, u.id, u.latest);
      if (!data.ok) continue;
      const result = await this.deps.manager.update(data.value, copy.status === 'disabled');
      if (!result.ok) continue;
      if (result.value === 'needs-consent') {
        if (this.waiting.get(u.id) !== u.latest.version) {
          this.deps.tell(u.id, 'An update asks for more permissions. Review it in Extensions.');
        }
        this.waiting.set(u.id, u.latest.version);
        continue;
      }
      this.waiting.delete(u.id);
      this.revoked.delete(u.id);
      if (copy.status !== 'disabled') this.deps.updated(u.id);
    }
    this.checkedAt = this.deps.clock();
    this.nextAt = this.checkedAt + EVERY_MS;
    this.deps.changed();
  }
}
