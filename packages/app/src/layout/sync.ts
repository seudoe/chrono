/** Which copy of the layout wins when this device and the account disagree (prompt 15 §8). */
import { type Layout, parseLayout } from './model.js';

/** What this device keeps: the layout, the account revision it was based on, unsent changes. */
export interface Stored {
  readonly layout: Layout;
  readonly rev: number;
  readonly dirty: boolean;
}

export interface Remote {
  readonly rev: number;
  readonly layout: unknown;
}

export interface Decision {
  /** Undefined: nothing saved anywhere, use the starting layout. */
  readonly layout: Layout | undefined;
  readonly rev: number;
  readonly dirty: boolean;
  /** Send this device's layout to the account. */
  readonly push: boolean;
}

/**
 * Last write wins. A device with unsent changes sends them first; otherwise a newer account copy
 * replaces the local one. A damaged account copy is ignored, never applied.
 */
export function decide(local: Stored | undefined, remote: Remote | undefined): Decision {
  const keep = (push: boolean): Decision => ({
    layout: local?.layout,
    rev: local?.rev ?? 0,
    dirty: local?.dirty ?? false,
    push,
  });
  if (remote === undefined) return keep(false);
  if (local?.dirty === true) return keep(true);
  const theirs = remote.layout === null ? undefined : parseLayout(remote.layout);
  if (theirs === undefined) return keep(local !== undefined && remote.layout === null);
  if (local === undefined || remote.rev > local.rev) {
    return { layout: theirs, rev: remote.rev, dirty: false, push: false };
  }
  return keep(false);
}
