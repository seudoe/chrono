/** Undo / redo over operation groups (prompt 04 §6.8), built on core's `planUndo`. */
import {
  domainError,
  err,
  newOpGroupId,
  newOpId,
  ok,
  planUndo,
  type DeviceId,
  type DomainError,
  type Operation,
  type OpContext,
  type Principal,
  type Result,
  type UndoConflict,
} from '@kalends/core';
import type { Db } from '@kalends/host/db';
import { applyOperations, type Applied, type PipelineDeps } from '@kalends/host/pipeline';
import { loadState, newTouched, touch } from '@kalends/host/store';

const UNDO_WINDOW_MS = 24 * 3600_000;

export interface HistoryDeps extends PipelineDeps {
  readonly actor: Principal;
  readonly deviceId: DeviceId;
}

export interface UndoOutcome {
  readonly applied: Applied;
  readonly groupId: string;
  /** What the undone group did, for the toast ("Undid: delete 3 items"). */
  readonly summary: string;
}

export type HistoryError = DomainError<
  | 'NOT_FOUND'
  | 'UNDO_CONFLICT'
  | 'OP_INVALID'
  | 'ACL_DENIED'
  | 'VALIDATION_FAILED'
  | 'REVISION_CONFLICT'
> & {
  readonly conflicts?: readonly UndoConflict[];
};

interface RedoEntry {
  readonly original: string;
  readonly inverse: string;
}

const readRedo = (db: Db): RedoEntry[] => {
  const raw = db.get("SELECT value FROM meta WHERE key = 'redo_stack'")?.value;
  return typeof raw === 'string' ? (JSON.parse(raw) as RedoEntry[]) : [];
};
const writeRedo = (db: Db, stack: readonly RedoEntry[]): void => {
  db.run("INSERT OR REPLACE INTO meta(key, value) VALUES ('redo_stack', ?)", [
    JSON.stringify(stack),
  ]);
};

export function groupOps(db: Db, groupId: string): Operation[] {
  return db
    .all('SELECT op_json FROM oplog WHERE group_id = ? ORDER BY seq', [groupId])
    .map((r) => JSON.parse(String(r.op_json)) as Operation);
}

function summarize(ops: readonly Operation[]): string {
  const kinds = new Map<string, number>();
  for (const o of ops) kinds.set(o.kind, (kinds.get(o.kind) ?? 0) + 1);
  return [...kinds.entries()].map(([k, n]) => (n > 1 ? `${k} ×${String(n)}` : k)).join(', ');
}

/** The group `undo` would undo now (newest user-visible group inside the 24 h window). */
export function nextUndoGroup(db: Db, nowMs: number): string | undefined {
  const since = new Date(nowMs - UNDO_WINDOW_MS).toISOString();
  return db.get<{ group_id: string }>(
    `SELECT group_id FROM oplog
     WHERE state = 'done' AND origin IN ('ui','ai','import') AND created_at >= ?
     GROUP BY group_id ORDER BY MAX(seq) DESC LIMIT 1`,
    [since],
  )?.group_id;
}

export const canUndo = (db: Db, nowMs: number): boolean => nextUndoGroup(db, nowMs) !== undefined;
export const canRedo = (db: Db): boolean => readRedo(db).length > 0;

function ctxFor(deps: HistoryDeps): OpContext {
  return {
    actor: deps.actor,
    deviceId: deps.deviceId,
    groupId: newOpGroupId(deps.ids),
    now: deps.now(),
    newOpId: () => newOpId(deps.ids),
  };
}

function planFor(deps: HistoryDeps, original: readonly Operation[], force: boolean) {
  const touched = newTouched();
  for (const op of original) touch(touched, op);
  const state = loadState(deps.db, touched);
  return planUndo(original, state, ctxFor(deps), { force });
}

/** Undo the newest group, or `groupId` if given. `force` applies despite conflicts. */
export function undo(
  deps: HistoryDeps,
  opts: { groupId?: string; force?: boolean } = {},
): Result<UndoOutcome, HistoryError> {
  const { db } = deps;
  const gid = opts.groupId ?? nextUndoGroup(db, Date.parse(deps.now()));
  if (gid === undefined) return err(domainError('NOT_FOUND', 'Nothing to undo.'));
  const original = groupOps(db, gid);
  if (original.length === 0) return err(domainError('NOT_FOUND', 'Nothing to undo.'));
  const plan = planFor(deps, original, opts.force === true);
  if (plan.conflicts.length > 0 && plan.ops.length === 0) {
    return err({
      ...domainError(
        'UNDO_CONFLICT',
        'Some of these changes were edited since. Undoing would overwrite them.',
      ),
      conflicts: plan.conflicts,
    });
  }
  const inverseGroup = plan.ops[0]?.groupId;
  if (inverseGroup === undefined) return err(domainError('OP_INVALID', 'Nothing to undo.'));
  const r = applyOperations(deps, deps.actor, plan.ops, {
    origin: 'system',
    inTx: (d) => {
      d.run("UPDATE oplog SET state = 'undone' WHERE group_id = ?", [gid]);
      d.run("UPDATE oplog SET state = 'undo' WHERE group_id = ?", [inverseGroup]);
      writeRedo(d, [...readRedo(d), { original: gid, inverse: inverseGroup }]);
    },
  });
  if (!r.ok) return err(r.error as HistoryError);
  return ok({ applied: r.value, groupId: gid, summary: summarize(original) });
}

/** Redo the most recently undone group by undoing its inverse. */
export function redo(
  deps: HistoryDeps,
  opts: { force?: boolean } = {},
): Result<UndoOutcome, HistoryError> {
  const { db } = deps;
  const stack = readRedo(db);
  const top = stack[stack.length - 1];
  if (top === undefined) return err(domainError('NOT_FOUND', 'Nothing to redo.'));
  const inverse = groupOps(db, top.inverse);
  const plan = planFor(deps, inverse, opts.force === true);
  if (plan.conflicts.length > 0 && plan.ops.length === 0) {
    return err({
      ...domainError(
        'UNDO_CONFLICT',
        'Some of these changes were edited since. Redoing would overwrite them.',
      ),
      conflicts: plan.conflicts,
    });
  }
  const newGroup = plan.ops[0]?.groupId;
  if (newGroup === undefined) return err(domainError('OP_INVALID', 'Nothing to redo.'));
  const r = applyOperations(deps, deps.actor, plan.ops, {
    origin: 'system',
    inTx: (d) => {
      d.run("UPDATE oplog SET state = 'done' WHERE group_id = ?", [top.original]);
      d.run("UPDATE oplog SET state = 'redone' WHERE group_id = ?", [top.inverse]);
      d.run("UPDATE oplog SET state = 'redo' WHERE group_id = ?", [newGroup]);
      writeRedo(d, stack.slice(0, -1));
    },
  });
  if (!r.ok) return err(r.error as HistoryError);
  return ok({
    applied: r.value,
    groupId: top.original,
    summary: summarize(groupOps(db, top.original)),
  });
}

/** A fresh user-visible group invalidates the redo stack (call from `applyOperations` wrappers). */
export function clearRedo(db: Db): void {
  writeRedo(db, []);
}
