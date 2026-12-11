/** Shared request plumbing: errors, limits and the signed-in context. */
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { z } from 'zod';
import type { Session } from './data/devices.js';
import type { UserData } from './data/user.js';

export interface Env {
  Variables: { requestId: string; session: Session; user: UserData };
}

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503 | 502;

export class ApiError extends Error {
  constructor(
    readonly status: ErrorStatus,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- a middleware
export const maxBody = (bytes: number) =>
  bodyLimit({
    maxSize: bytes,
    onError: () => {
      throw new ApiError(413, 'TOO_LARGE', 'The request is too large.');
    },
  });

export async function jsonBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let value: unknown;
  try {
    value = await c.req.json();
  } catch {
    throw new ApiError(400, 'VALIDATION', 'The body is not JSON.');
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(
      400,
      'VALIDATION',
      'The request is not valid.',
      parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return parsed.data;
}

/** A fixed window per key, kept in memory (one server process). */
export function rateLimiter(now: () => number) {
  const windows = new Map<string, { until: number; used: number }>();
  return (key: string, limit: number, windowMs: number): void => {
    const t = now();
    let w = windows.get(key);
    if (w === undefined || w.until <= t) {
      if (windows.size > 10_000) windows.clear();
      w = { until: t + windowMs, used: 0 };
      windows.set(key, w);
    }
    w.used += 1;
    if (w.used > limit) {
      throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Wait a little and try again.');
    }
  };
}
