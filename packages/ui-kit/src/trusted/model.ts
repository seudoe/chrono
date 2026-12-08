/**
 * View-model types for the trusted extension UI (prompt 03 §8). Core does not model ACLs yet
 * (core spec §9), so these are ui-kit-local shapes the app maps into (decision N34). Pure
 * helpers only; no React.
 */

export type ExtensionSource = 'development' | 'file' | 'marketplace';

export interface ExtensionIdentity {
  /** `publisher.name` installation id. */
  readonly id: string;
  readonly displayName: string;
  readonly version: string;
  readonly source: ExtensionSource;
  /** Image URL for the extension icon; a generic puzzle icon is drawn when absent. */
  readonly iconUrl?: string | undefined;
}

/** A capability already phrased in plain language by the host ("Connect to: codeforces.com"). */
export interface CapabilityGroup {
  readonly id: string;
  readonly label: string;
  readonly detail?: string | undefined;
}

export type AccessLevel =
  | 'discover'
  | 'availability'
  | 'read_basic'
  | 'read_full'
  | 'update'
  | 'delete'
  | 'move'
  | 'create'
  | 'manage_directories';

export const ACCESS_LEVELS: readonly AccessLevel[] = [
  'discover',
  'availability',
  'read_basic',
  'read_full',
  'update',
  'delete',
  'move',
  'create',
  'manage_directories',
];

export type GrantDuration = 'once' | 'hour' | 'session' | 'always';

export const GRANT_DURATIONS: readonly GrantDuration[] = ['once', 'hour', 'session', 'always'];

export interface PermissionDecision {
  readonly directoryIds: readonly string[];
  readonly level: AccessLevel;
  readonly duration: GrantDuration;
}

/** The step of the resolution order (core spec §9) that decided. */
export type TraceStep =
  'restriction' | 'capability' | 'manager' | 'explicit' | 'ancestor' | 'default';

export interface ResolutionTrace {
  readonly allowed: boolean;
  readonly level: AccessLevel;
  readonly step: TraceStep;
  /** Path of the item or directory the deciding rule sits on, e.g. "Examinations/". */
  readonly subject?: string | undefined;
  /** Free-text extra from the resolver (restriction kind, etc.). */
  readonly note?: string | undefined;
}

export interface CapabilityDiff {
  readonly added: readonly CapabilityGroup[];
  readonly removed: readonly CapabilityGroup[];
  readonly unchanged: readonly CapabilityGroup[];
}

/** Escalation diff by capability id; order follows `next` (then `previous` for removals). */
export function diffCapabilities(
  previous: readonly CapabilityGroup[],
  next: readonly CapabilityGroup[],
): CapabilityDiff {
  const before = new Set(previous.map((c) => c.id));
  const after = new Set(next.map((c) => c.id));
  return {
    added: next.filter((c) => !before.has(c.id)),
    removed: previous.filter((c) => !after.has(c.id)),
    unchanged: next.filter((c) => before.has(c.id)),
  };
}

/** First 8 + last 4 hex chars of a file hash, for display next to the full value in a title. */
export function shortHash(hash: string): string {
  const clean = hash.replace(/^sha256[:-]/i, '');
  return clean.length <= 16 ? clean : `${clean.slice(0, 8)}…${clean.slice(-4)}`;
}
