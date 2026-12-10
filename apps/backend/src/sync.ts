/** Server side of sync (prompt 08 §5): apply a device's changes, hand out what is new. */
import { log } from './log.js';
import type { EntityType, Operation } from '@chrono/core';
import {
  type Change,
  mergeOp,
  parseOperation,
  type PullPage,
  type PushResult,
  type PushStatus,
} from '@chrono/sync';
import { randomUUID } from 'node:crypto';
import { isValidEntity, type UserData } from './data/user.js';

/** Points an operation at the item that survived when two devices created the same thing. */
function redirect(op: Operation, aliases: readonly [string, string][]): Operation {
  if (aliases.length === 0 || op.kind === 'item.create') return op;
  let text = JSON.stringify(op);
  for (const [from, to] of aliases) {
    if (!text.includes(from)) continue;
    text = text.replaceAll(`"${from}"`, `"${to}"`).replaceAll(`"${from}|`, `"${to}|`);
  }
  return JSON.parse(text) as Operation;
}

/** The entities an operation changed on the device that made it. */
function named(op: Operation): [EntityType, string][] {
  const list: [EntityType, string][] = [[op.entity.type, op.entity.id]];
  if (op.kind === 'directory.delete' || op.kind === 'directory.restore') {
    for (const id of op.payload.directoryIds) list.push(['directory', id]);
    for (const id of op.payload.itemIds) list.push(['item', id]);
  }
  return list;
}

function applyOne(user: UserData, deviceId: string, op: Operation, now: number): PushResult {
  const seen = user.opResult(op.opId);
  if (seen !== undefined) {
    return {
      opId: op.opId,
      status: String(seen.status) as PushStatus,
      ...(typeof seen.code === 'string' ? { code: seen.code } : {}),
      ...(typeof seen.message === 'string' ? { message: seen.message } : {}),
    };
  }
  const target = redirect(op, user.aliases());
  let merged = mergeOp(user.view, target);
  const invalid = merged.writes.find((w) => w.entity !== null && !isValidEntity(w.type, w.entity));
  if (invalid !== undefined) {
    merged = {
      status: 'rejected',
      writes: [],
      conflicts: [],
      code: 'VALIDATION',
      message: `The ${invalid.type} is not valid.`,
    };
  }
  for (const w of merged.writes) user.put(w, now);
  if (merged.alias !== undefined) user.saveAlias(merged.alias.from, merged.alias.to);
  for (const c of merged.conflicts) {
    user.addConflict({ ...c, id: randomUUID(), deviceId, createdAt: op.createdAt });
  }
  // The sender applied this change to its own copy. Send back everything it named that the
  // server did not just write, so a different outcome here reaches that device too.
  const written = new Set(merged.writes.map((w) => `${w.type} ${w.key}`));
  for (const [type, key] of named(target)) {
    if (!written.has(`${type} ${key}`)) user.resend(type, key);
  }
  user.saveOpResult(op.opId, merged.status, merged.code, merged.message, now);
  return {
    opId: op.opId,
    status: merged.status,
    ...(merged.code === undefined ? {} : { code: merged.code }),
    ...(merged.message === undefined ? {} : { message: merged.message }),
  };
}

/** One transaction per operation: a bad one is reported and the rest still apply. */
export function push(
  user: UserData,
  deviceId: string,
  ops: readonly unknown[],
  now: number,
): PushResult[] {
  return ops.map((raw) => {
    const op = parseOperation(raw);
    if (op === undefined) {
      const opId = (raw as { opId?: unknown } | null)?.opId;
      return {
        opId: typeof opId === 'string' ? opId : '',
        status: 'rejected',
        code: 'VALIDATION',
        message: 'The change is not in a known format.',
      };
    }
    try {
      return user.transaction(() => applyOne(user, deviceId, op, now));
    } catch (error) {
      log('sync: could not apply an operation', op.kind, error);
      return {
        opId: op.opId,
        status: 'rejected',
        code: 'INTERNAL',
        message: 'The server could not apply this change.',
      };
    }
  });
}

/**
 * A page also carries what its entries lean on (their item, folders, reminders), because the device
 * may not have it: it can be on a later page, or gone since the device emptied its trash.
 */
function withRelated(user: UserData, page: readonly Change[]): Change[] {
  const out = new Map(page.map((c) => [`${c.type} ${c.key}`, c]));
  const add = (more: readonly Change[]): void => {
    for (const c of more) if (!out.has(`${c.type} ${c.key}`)) out.set(`${c.type} ${c.key}`, c);
  };
  const field = (c: Change, name: string): string | undefined => {
    const value = (c.entity as Record<string, unknown> | null)?.[name];
    return typeof value === 'string' ? value : undefined;
  };
  const found = (name: string, changes: Iterable<Change>): string[] => [
    ...new Set([...changes].flatMap((c) => field(c, name) ?? [])),
  ];

  add(user.currentOf('item', [...found('itemId', page), ...found('seriesId', page)]));
  const items = [...out.values()].filter((c) => c.type === 'item' && c.entity !== null);
  add(user.recordsOf(items.map((c) => c.key)));
  let wanted = [...found('directoryId', items), ...found('parentId', page)];
  while (wanted.length > 0) {
    const folders = user.currentOf('directory', wanted);
    add(folders);
    wanted = found('parentId', folders).filter((id) => !out.has(`directory ${id}`));
  }
  return [...out.values()];
}

export function pull(user: UserData, cursor: number, limit: number): PullPage | 'resync' {
  const { seq, pruned } = user.cursor();
  // A cursor from the future means the server's data was replaced.
  if ((cursor > 0 && cursor < pruned) || cursor > seq) return 'resync';
  const rows = user.changesAfter(cursor, limit + 1);
  const hasMore = rows.length > limit;
  const changes = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? (changes.at(-1)?.seq ?? cursor) : seq;
  return {
    changes: withRelated(user, changes),
    conflicts: user.conflictsBetween(cursor, nextCursor),
    nextCursor,
    hasMore,
  };
}
