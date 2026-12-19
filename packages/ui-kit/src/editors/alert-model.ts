import type { Duration } from '@synqroy/core';

export const OFFSET_UNITS = ['minutes', 'hours', 'days', 'weeks'] as const;
export type OffsetUnit = (typeof OFFSET_UNITS)[number];
export type OffsetDirection = 'before' | 'after';

export interface OffsetParts {
  readonly amount: number;
  readonly unit: OffsetUnit;
  readonly direction: OffsetDirection;
}

const UNIT_RE: Record<OffsetUnit, RegExp> = {
  minutes: /^PT(\d+)M$/,
  hours: /^PT(\d+)H$/,
  days: /^P(\d+)D$/,
  weeks: /^P(\d+)W$/,
};

/**
 * Splits an alert offset into the editor's three controls. Returns `null` for shapes the simple
 * editor cannot show (mixed units, seconds, months); the caller falls back to a read-only summary.
 *
 * @example offsetParts('-PT15M') // { amount: 15, unit: 'minutes', direction: 'before' }
 */
export function offsetParts(offset: Duration | string): OffsetParts | null {
  const negative = offset.startsWith('-');
  const body = negative || offset.startsWith('+') ? offset.slice(1) : offset;
  if (body === 'PT0S' || body === 'P0D') return { amount: 0, unit: 'minutes', direction: 'before' };
  for (const unit of OFFSET_UNITS) {
    const match = UNIT_RE[unit].exec(body);
    if (match?.[1] !== undefined) {
      return { amount: Number(match[1]), unit, direction: negative ? 'before' : 'after' };
    }
  }
  return null;
}

/** Builds an ISO 8601 offset; `before` is negative. Zero is always `PT0S`. */
export function offsetFromParts(parts: OffsetParts): Duration {
  const n = Math.max(0, Math.trunc(parts.amount));
  if (n === 0) return 'PT0S' as Duration;
  const body =
    parts.unit === 'minutes'
      ? `PT${String(n)}M`
      : parts.unit === 'hours'
        ? `PT${String(n)}H`
        : parts.unit === 'days'
          ? `P${String(n)}D`
          : `P${String(n)}W`;
  return (parts.direction === 'before' ? `-${body}` : body) as Duration;
}
