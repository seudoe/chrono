/**
 * Network answers from files (`test/fixtures/network/*.json`), shared by the mock host and the
 * development window. The request still passes the real origin checks first.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Resolver, Transport, TransportRequest } from './network.js';

export const NetworkMockSchema = z
  .object({
    /** Full address; `*` stands for any run of characters. */
    url: z.string().min(1),
    method: z.string().default('GET'),
    status: z.number().int().min(100).max(599).default(200),
    headers: z.record(z.string(), z.string()).default({}),
    /** Text, or any JSON value which is sent as JSON. */
    body: z.unknown().optional(),
    delayMs: z.number().int().nonnegative().default(0),
    /** Fail instead of answering. */
    fail: z.enum(['offline', 'timeout']).optional(),
  })
  .strict();
export type NetworkMock = z.input<typeof NetworkMockSchema>;
type Parsed = z.output<typeof NetworkMockSchema>;

/** A list, or a folder (or file) of JSON files each holding one mock or a list. */
export function loadMocks(source: string | readonly NetworkMock[]): Parsed[] {
  if (typeof source !== 'string') return source.map((m) => NetworkMockSchema.parse(m));
  const files = statSync(source).isDirectory()
    ? readdirSync(source)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .map((f) => join(source, f))
    : [source];
  return files.flatMap((f) => {
    const data = JSON.parse(readFileSync(f, 'utf8')) as unknown;
    return (Array.isArray(data) ? data : [data]).map((m) => NetworkMockSchema.parse(m));
  });
}

const matches = (pattern: string, url: string): boolean =>
  new RegExp(
    `^${pattern
      .split('*')
      .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  ).test(url);

export const findMock = (
  mocks: readonly Parsed[],
  method: string,
  url: string,
): Parsed | undefined =>
  mocks.find((m) => m.method.toUpperCase() === method.toUpperCase() && matches(m.url, url));

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new Error('aborted'));
    });
  });

/**
 * Answers from `mocks`; anything unmatched goes to `otherwise`, or fails when there is none.
 * Pair it with `mockResolver` so mocked hosts need no DNS.
 */
export function mockTransport(
  mocks: () => readonly Parsed[],
  otherwise?: Transport,
  seen?: (request: TransportRequest, mocked: boolean) => void,
): Transport {
  return async (request) => {
    const mock = findMock(mocks(), request.method, request.url.href);
    seen?.(request, mock !== undefined);
    if (mock === undefined) {
      if (otherwise !== undefined) return otherwise(request);
      throw new Error(`No network mock for ${request.method} ${request.url.href}`);
    }
    if (mock.delayMs > 0) await wait(mock.delayMs, request.signal);
    if (mock.fail === 'offline') throw new Error('offline');
    if (mock.fail === 'timeout') await wait(2 ** 31 - 1, request.signal);
    const text = typeof mock.body === 'string' ? mock.body : JSON.stringify(mock.body ?? null);
    return {
      status: mock.status,
      headers: {
        'content-type': typeof mock.body === 'string' ? 'text/plain' : 'application/json',
        ...mock.headers,
      },
      body: new TextEncoder().encode(mock.body === undefined ? '' : text),
    };
  };
}

/** A public documentation address, so mocked names pass the private-address guard. */
export const mockResolver: Resolver = () => Promise.resolve(['93.184.216.34']);
