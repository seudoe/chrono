/** Token buckets per rate class (prompt 05 §5.5). The clock is injected so tests are exact. */
import type { RateLimit } from './config.js';

export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    private readonly limit: RateLimit,
    now: number,
  ) {
    this.tokens = limit.burst;
    this.last = now;
  }

  /** Takes one token. When refused, `retryAfterMs` says when one will be available. */
  take(now: number): { readonly ok: true } | { readonly ok: false; readonly retryAfterMs: number } {
    const elapsed = Math.max(0, now - this.last) / 1000;
    this.tokens = Math.min(this.limit.burst, this.tokens + elapsed * this.limit.perSecond);
    this.last = now;
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return { ok: true };
    }
    return {
      ok: false,
      retryAfterMs: Math.ceil(((1 - this.tokens) / this.limit.perSecond) * 1000),
    };
  }
}

export class RateLimiter<K extends string> {
  private readonly buckets = new Map<K, TokenBucket>();

  constructor(
    private readonly limits: Readonly<Record<K, RateLimit>>,
    private readonly clock: () => number = Date.now,
  ) {}

  take(kind: K): { readonly ok: true } | { readonly ok: false; readonly retryAfterMs: number } {
    const now = this.clock();
    let b = this.buckets.get(kind);
    if (b === undefined) {
      b = new TokenBucket(this.limits[kind], now);
      this.buckets.set(kind, b);
    }
    return b.take(now);
  }
}
