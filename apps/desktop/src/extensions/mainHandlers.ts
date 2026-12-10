/**
 * RPC methods answered by the main process (prompt 05 §7). The router has already checked state,
 * capability, rate and parameter shape; these only do the work. Methods with no handler here and
 * none in the data service are reported to the extension as not available.
 */
import { err, ok, type Capability } from '@chrono/core';
import { extError } from './errors.js';
import type { NetworkBroker, FetchParams } from './network.js';
import type { Handler } from './router.js';

export interface SecretCipher {
  available(): Promise<boolean>;
  encrypt(plain: string): Promise<Buffer>;
  decrypt(blob: Buffer): Promise<string>;
}

export interface MainHandlerDeps {
  readonly network: Pick<NetworkBroker, 'fetch'>;
  readonly caller: (id: string) => { approvedOrigins: readonly string[]; dev: boolean } | undefined;
  readonly admin: (
    op: string,
    args: unknown,
  ) => Promise<{ ok: true; value: unknown } | { ok: false; error: { message: string } }>;
  readonly cipher: SecretCipher;
  readonly notify: (extensionId: string, title: string, body: string, itemId?: string) => void;
  readonly log: (extensionId: string, level: string, message: string) => void;
  readonly environment: () => Readonly<Record<string, unknown>>;
}

const internal = (m: string) => err(extError('INTERNAL', m));

export function mainHandlers(deps: MainHandlerDeps): Record<string, Handler> {
  const noCipher = () =>
    err(extError('INTERNAL', 'This computer has no secure storage, so secrets cannot be kept.'));
  const logAt =
    (level: string): Handler =>
    (p, ctx) => {
      deps.log(ctx.conn.extensionId, level, (p as { message: string }).message);
      return ok(null);
    };
  return {
    'network.fetch': (p, ctx) => {
      const caller = deps.caller(ctx.conn.extensionId);
      if (caller === undefined) return err(extError('EXTENSION_DISABLED', 'Not installed.'));
      return deps.network.fetch(
        { extensionId: ctx.conn.extensionId, ...caller, signal: ctx.signal },
        p as FetchParams,
      );
    },
    'secrets.set': async (p, ctx) => {
      if (!(await deps.cipher.available())) return noCipher();
      const { key, value } = p as { key: string; value: string };
      const r = await deps.admin('secretPut', {
        id: ctx.conn.extensionId,
        key,
        blob: (await deps.cipher.encrypt(value)).toString('base64'),
      });
      return r.ok ? ok(null) : internal(r.error.message);
    },
    'secrets.get': async (p, ctx) => {
      if (!(await deps.cipher.available())) return noCipher();
      const { key } = p as { key: string };
      const r = await deps.admin('secretGet', { id: ctx.conn.extensionId, key });
      if (!r.ok) return internal(r.error.message);
      if (typeof r.value !== 'string') return ok(null);
      try {
        return ok(await deps.cipher.decrypt(Buffer.from(r.value, 'base64')));
      } catch {
        return internal('The stored secret could not be read.');
      }
    },
    'secrets.delete': async (p, ctx) => {
      const { key } = p as { key: string };
      const r = await deps.admin('secretDelete', { id: ctx.conn.extensionId, key });
      return r.ok ? ok(null) : internal(r.error.message);
    },
    'notifications.show': (p, ctx) => {
      const n = p as { title: string; body?: string; itemId?: string };
      deps.notify(ctx.conn.extensionId, n.title, n.body ?? '', n.itemId);
      return ok(null);
    },
    'permissions.check': (p, ctx) =>
      ok({ granted: ctx.state.approved.has((p as { capability: Capability }).capability) }),
    'environment.get': () => ok(deps.environment()),
    'log.debug': logAt('debug'),
    'log.info': logAt('info'),
    'log.warn': logAt('warn'),
    'log.error': logAt('error'),
  };
}
