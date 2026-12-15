/**
 * RpcRouter (prompt 05 §5): the single entry for every extension request. Identity is the
 * connection (`Conn`, minted when the supervisor created the MessagePort), never anything in the
 * message (G3). Order of checks, cheapest first: envelope → state → in-flight cap → method →
 * surface → proposal → capability ceiling → rate limit → schema → handler. Every outcome is
 * audited without params or results. Errors never carry stacks or paths.
 */
import {
  errorResponse,
  isMethodName,
  methodDef,
  okResponse,
  parseInbound,
  type MethodDef,
  type RpcErrorCode,
} from '@kalends/protocol';
import type { Capability } from '@kalends/core';
import type { ExtensionLimits } from './config.js';
import { extError, type ExtError, type ExtResult } from './errors.js';
import { RateLimiter } from './rate.js';

/** Who is on the other end of a port. Created by the supervisor, held by the router. */
export interface Conn {
  readonly extensionId: string;
  readonly kind: 'worker' | 'view';
  readonly viewId?: string;
  readonly connId: string;
}

export interface ExtState {
  readonly status: 'active' | 'disabled' | 'quarantined' | 'revoked';
  readonly approved: ReadonlySet<Capability>;
  readonly dev: boolean;
  /** Proposed APIs the manifest lists (honoured for development installs only). */
  readonly proposals: ReadonlySet<string>;
}

export interface HandlerCtx {
  readonly conn: Conn;
  readonly state: ExtState;
  readonly signal: AbortSignal;
}
export type Handler = (
  params: unknown,
  ctx: HandlerCtx,
) => Promise<ExtResult<unknown>> | ExtResult<unknown>;

export interface RouterDeps {
  readonly limits: ExtensionLimits;
  readonly clock: () => number;
  readonly state: (extensionId: string) => ExtState | undefined;
  /** Methods that run in the data service (items.*, directories.*, storage.*, …). */
  readonly isData: (method: string) => boolean;
  readonly data: (
    extensionId: string,
    method: string,
    params: unknown,
  ) => Promise<ExtResult<unknown>>;
  /** Methods that run in main (network, notifications, views, …). */
  readonly handlers: Readonly<Record<string, Handler>>;
  readonly audit: (e: {
    extensionId: string;
    method: string;
    outcome: 'ok' | 'denied' | 'error';
    code?: RpcErrorCode;
  }) => void;
  /** Development tools only: each call with its parameters, which the audit never sees. */
  readonly trace?: (e: {
    extensionId: string;
    method: string;
    params: unknown;
    outcome: 'ok' | 'denied' | 'error';
    code?: RpcErrorCode;
  }) => void;
  /** Called for protocol violations (garbage, forged versions); the supervisor counts these. */
  readonly onViolation: (conn: Conn, what: 'invalid' | 'bad_version' | 'oversize') => void;
}

type Reply = ReturnType<typeof okResponse> | ReturnType<typeof errorResponse>;

const DENIED_CODES = new Set<string>([
  'CAPABILITY_MISSING',
  'ACL_DENIED',
  'NETWORK_ORIGIN_DENIED',
  'EXTENSION_DISABLED',
  'PROPOSAL_NOT_ENABLED',
]);

export class RpcRouter {
  private readonly limiters = new Map<
    string,
    RateLimiter<'read' | 'write' | 'notify' | 'status' | 'network' | 'other'>
  >();
  private readonly inFlight = new Map<string, Map<string | number, AbortController>>();

  constructor(private readonly deps: RouterDeps) {}

  /** Drops everything for an extension (deactivated, killed, uninstalled): cancels in-flight work. */
  forget(extensionId: string): void {
    for (const [key, map] of this.inFlight) {
      if (!key.startsWith(`${extensionId}\u0000`)) continue;
      for (const c of map.values()) c.abort(new Error('closed'));
      this.inFlight.delete(key);
    }
    this.limiters.delete(extensionId);
  }

  inFlightCount(extensionId: string): number {
    let n = 0;
    for (const [key, map] of this.inFlight)
      if (key.startsWith(`${extensionId}\u0000`)) n += map.size;
    return n;
  }

  /** Handles one inbound message from `conn`. Resolves to the reply to post back, if any. */
  async handle(conn: Conn, raw: unknown): Promise<Reply | undefined> {
    const parsed = parseInbound(raw);
    if (parsed.kind === 'invalid' || parsed.kind === 'bad_version') {
      this.deps.onViolation(conn, parsed.kind);
      const id = idOf(raw);
      return id === undefined
        ? undefined
        : errorResponse(
            id,
            parsed.kind === 'bad_version' ? 'API_VERSION_UNSUPPORTED' : 'VALIDATION_FAILED',
            'The message is not valid.',
          );
    }
    const flightKey = `${conn.extensionId}\u0000${conn.connId}`;
    if (parsed.kind === 'cancel') {
      this.inFlight.get(flightKey)?.get(parsed.message.cancel)?.abort(new Error('cancelled'));
      return undefined;
    }
    const { id, method } = parsed.message;
    const params = parsed.message.params ?? {};
    const fail = (
      e: ExtError,
      outcome: 'denied' | 'error' = DENIED_CODES.has(e.code) ? 'denied' : 'error',
    ): Reply => {
      this.deps.audit({ extensionId: conn.extensionId, method, outcome, code: e.code });
      this.deps.trace?.({ extensionId: conn.extensionId, method, params, outcome, code: e.code });
      return errorResponse(
        id,
        e.code,
        e.message,
        e.details === undefined ? undefined : { ...e.details },
      );
    };

    const state = this.deps.state(conn.extensionId);
    if (state?.status !== 'active')
      return fail(extError('EXTENSION_DISABLED', 'This extension is not active.'));

    const flight = this.inFlight.get(flightKey) ?? new Map<string | number, AbortController>();
    this.inFlight.set(flightKey, flight);
    if (flight.has(id))
      return fail(extError('VALIDATION_FAILED', 'That request id is already in use.'));
    if (this.inFlightCount(conn.extensionId) >= this.deps.limits.maxInFlight) {
      return fail(extError('TOO_MANY_REQUESTS_IN_FLIGHT', 'Too many requests are waiting.'));
    }

    if (!isMethodName(method))
      return fail(extError('METHOD_NOT_FOUND', 'That method does not exist.'));
    const def: MethodDef | undefined = methodDef(method);
    if (def === undefined) return fail(extError('METHOD_NOT_FOUND', 'That method does not exist.'));
    if (conn.kind === 'view' && !def.view) {
      return fail(extError('METHOD_NOT_FOUND', 'That method is not available to views.'));
    }
    if (def.proposal !== undefined && !(state.dev && state.proposals.has(def.proposal))) {
      return fail(extError('PROPOSAL_NOT_ENABLED', 'That is a proposed API and is not enabled.'));
    }
    if (def.requires.length > 0 && !def.requires.some((c) => state.approved.has(c))) {
      return fail(
        extError('CAPABILITY_MISSING', 'This extension has not been given that permission.', {
          capability: def.requires[0],
        }),
      );
    }
    let limiter = this.limiters.get(conn.extensionId);
    if (limiter === undefined) {
      limiter = new RateLimiter(this.deps.limits.rate, this.deps.clock);
      this.limiters.set(conn.extensionId, limiter);
    }
    const taken = limiter.take(def.rate);
    if (!taken.ok) {
      return fail(
        extError('RATE_LIMITED', 'Too many requests. Slow down.', {
          retryAfterMs: taken.retryAfterMs,
        }),
      );
    }
    const valid = def.params.safeParse(params);
    if (!valid.success) {
      const issue = valid.error.issues[0];
      return fail(
        extError(
          'VALIDATION_FAILED',
          `Invalid parameters${issue === undefined ? '' : `: ${issue.path.join('.')} ${issue.message}`}.`,
        ),
      );
    }

    const ac = new AbortController();
    flight.set(id, ac);
    try {
      const run = this.deps.isData(method)
        ? this.deps.data(conn.extensionId, method, valid.data)
        : this.deps.handlers[method]?.(valid.data, { conn, state, signal: ac.signal });
      if (run === undefined)
        return fail(extError('METHOD_NOT_FOUND', 'That method is not available yet.'));
      const result = await run;
      if (ac.signal.aborted) return fail(extError('CANCELLED', 'The request was cancelled.'));
      if (!result.ok) return fail(result.error);
      this.deps.audit({ extensionId: conn.extensionId, method, outcome: 'ok' });
      this.deps.trace?.({ extensionId: conn.extensionId, method, params, outcome: 'ok' });
      return okResponse(id, result.value ?? null);
    } catch {
      // Never leak internals (paths, stacks) to extension code.
      return fail(extError('INTERNAL', 'Something went wrong.'), 'error');
    } finally {
      flight.delete(id);
    }
  }
}

function idOf(raw: unknown): string | number | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const id = (raw as { id?: unknown }).id;
  if (typeof id === 'string' && id.length > 0 && id.length <= 64) return id;
  if (typeof id === 'number' && Number.isInteger(id) && id >= 0) return id;
  return undefined;
}
