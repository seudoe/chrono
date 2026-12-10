import { z } from 'zod';

export class ApiError extends Error {
  constructor(
    /** 0 when the server could not be reached. */
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const Tokens = z.object({
  accessToken: z.string(),
  expiresIn: z.number(),
  refreshToken: z.string(),
  userId: z.string(),
  deviceId: z.string(),
});
export type Tokens = z.infer<typeof Tokens>;

const Account = z.object({
  userId: z.string(),
  email: z.string(),
  storage: z.object({ usedBytes: z.number(), quotaBytes: z.number() }),
});
export type AccountInfo = z.infer<typeof Account>;

const Device = z.object({
  id: z.string(),
  name: z.string(),
  platform: z.string(),
  createdAt: z.number(),
  lastSeenAt: z.number(),
});
export type Device = z.infer<typeof Device>;

const AiAnswer = z.object({ text: z.string(), data: z.unknown().optional() });
export type AiAnswer = z.infer<typeof AiAnswer>;

const ErrorBody = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
const anything = z.looseObject({});

export interface ClientOptions {
  readonly baseUrl: string;
  /** A current access token, or undefined when signed out. */
  readonly token: () => Promise<string | undefined>;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- ApiClient is derived from this
export function createApiClient(options: ClientOptions) {
  const send = options.fetch ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, '');

  async function request(
    method: string,
    path: string,
    body: unknown,
    signedIn: boolean,
    signal?: AbortSignal,
  ): Promise<Response> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (signedIn) {
      const token = await options.token();
      if (token === undefined) throw new ApiError(401, 'SESSION_ENDED', 'Sign in again.');
      headers.authorization = `Bearer ${token}`;
    }
    let response: Response;
    try {
      response = await send(`${base}${path}`, {
        method,
        headers,
        signal: signal ?? AbortSignal.timeout(options.timeoutMs ?? 30_000),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiError(0, 'OFFLINE', 'The server could not be reached.');
    }
    if (response.ok) return response;
    const parsed = ErrorBody.safeParse(await response.json().catch(() => undefined));
    throw parsed.success
      ? new ApiError(response.status, parsed.data.error.code, parsed.data.error.message)
      : new ApiError(response.status, 'INTERNAL', 'The server answered with an error.');
  }

  async function json<T>(
    schema: z.ZodType<T>,
    method: string,
    path: string,
    body?: unknown,
    signedIn = true,
  ): Promise<T> {
    const response = await request(method, path, body, signedIn);
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) {
      throw new ApiError(response.status, 'BAD_ANSWER', 'The server sent something unexpected.');
    }
    return parsed.data;
  }

  const done = async (method: string, path: string, body?: unknown): Promise<void> => {
    await json(anything, method, path, body);
  };

  return {
    authorizeUrl(query: {
      challenge: string;
      state: string;
      redirectUri: string;
      deviceName: string;
      platform: string;
    }): string {
      const q = new URLSearchParams({
        code_challenge: query.challenge,
        state: query.state,
        redirect_uri: query.redirectUri,
        device_name: query.deviceName,
        platform: query.platform,
      });
      return `${base}/v1/desktop/authorize?${q.toString()}`;
    },
    exchange: (body: { code: string; codeVerifier: string; redirectUri: string }) =>
      json(Tokens.extend({ email: z.string() }), 'POST', '/v1/desktop/token', body, false),
    refresh: (refreshToken: string) =>
      json(Tokens, 'POST', '/v1/auth/refresh', { refreshToken }, false),
    signOut: () => done('POST', '/v1/auth/signout'),

    account: () => json(Account, 'GET', '/v1/account'),
    exportAccount: async (): Promise<string> =>
      (await request('GET', '/v1/account/export', undefined, true)).text(),
    deleteAccount: (confirmEmail: string) => done('DELETE', '/v1/account', { confirmEmail }),
    devices: () =>
      json(z.object({ current: z.string(), devices: z.array(Device) }), 'GET', '/v1/devices'),
    renameDevice: (id: string, name: string) =>
      done('PATCH', `/v1/devices/${encodeURIComponent(id)}`, { name }),
    removeDevice: (id: string, wipe: boolean) =>
      done('DELETE', `/v1/devices/${encodeURIComponent(id)}?wipe=${String(wipe)}`),

    /** The sync answers are typed by the caller (`@chrono/sync`), which validates entities. */
    push: async (ops: readonly unknown[]): Promise<unknown[]> =>
      (await json(z.object({ results: z.array(z.unknown()) }), 'POST', '/v1/sync/push', { ops }))
        .results,
    pull: (cursor: number): Promise<unknown> =>
      json(
        z.looseObject({
          changes: z.array(z.unknown()),
          conflicts: z.array(z.unknown()),
          nextCursor: z.number(),
          hasMore: z.boolean(),
        }),
        'GET',
        `/v1/sync/pull?cursor=${String(cursor)}`,
      ),
    /** Calls `onChange` whenever another device wrote something; ends when the stream does. */
    async events(onChange: () => void, signal: AbortSignal): Promise<void> {
      const response = await request('GET', '/v1/sync/events', undefined, true, signal);
      if (response.body === null) return;
      const decoder = new TextDecoder();
      const reader = response.body.getReader();
      let buffer = '';
      for (;;) {
        const { done: ended, value } = (await reader.read()) as {
          done: boolean;
          value?: Uint8Array;
        };
        if (ended) return;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        if (lines.some((l) => l.trim() === 'event: changed')) onChange();
      }
    },

    saveInstallation: (
      id: string,
      data: {
        version: string;
        name: string;
        enabled: boolean;
        capabilities: readonly string[];
      },
    ) => done('PUT', `/v1/installations/${encodeURIComponent(id)}`, data),
    removeInstallation: (id: string) =>
      done('DELETE', `/v1/installations/${encodeURIComponent(id)}`),
    installations: () =>
      json(
        z.object({
          installations: z.array(
            z.object({
              id: z.string(),
              data: z.looseObject({ name: z.string(), version: z.string() }),
            }),
          ),
        }),
        'GET',
        '/v1/installations',
      ),
    lease: (extensionId: string, jobId: string, intervalSec: number) =>
      json(z.object({ granted: z.boolean() }), 'POST', '/v1/jobs/lease', {
        extensionId,
        jobId,
        intervalSec,
      }),
    aiComplete: (body: { extensionId: string; prompt: string; schema?: unknown }) =>
      json(AiAnswer, 'POST', '/v1/ai/complete', body),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
