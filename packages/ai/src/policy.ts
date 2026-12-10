/** What may happen without asking (prompt 09 §6). Enforced by the app, whatever the model says. */
import type { WriteRequest } from './tools.js';

export type Strictness = 'standard' | 'always';

/**
 * Only a single new item is ever applied without a click, and not in a turn that has read text
 * the user did not write.
 */
export function needsConfirmation(input: {
  readonly requests: readonly WriteRequest[];
  readonly single: boolean;
  readonly tainted: boolean;
  readonly strictness: Strictness;
  /** The folder the new item names does not exist yet. */
  readonly createsDirectory?: boolean;
}): boolean {
  const [first, ...rest] = input.requests;
  return !(
    input.single &&
    rest.length === 0 &&
    first?.tool === 'create_item' &&
    !input.tainted &&
    input.strictness === 'standard' &&
    input.createsDirectory !== true
  );
}

/** Large or destructive proposals need a second, explicit confirmation. */
export function bulkWarning(items: number, deletions: number): string | undefined {
  if (deletions > 10) return `This deletes ${String(deletions)} items.`;
  if (items > 50) return `This changes ${String(items)} items.`;
  return undefined;
}
