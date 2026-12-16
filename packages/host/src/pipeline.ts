/**
 * The single write path (prompt 04 §5): validate → authorise → transaction → publish.
 * Every change to user data goes through `applyOperations`; nothing else writes entity tables.
 */
import {
  DirectorySchema,
  ItemSchema,
  domainError,
  err,
  isProvided,
  lockViolation,
  ok,
  reduceAll,
  treeOf,
  validateCreate,
  validateMove,
  validateRename,
  type Directory,
  type DomainError,
  type IdGenerator,
  type Instant,
  type Operation,
  type OpsState,
  type Principal,
  type Result,
} from '@kalends/core';
import type { Db } from './db.js';
import { getItem } from './queries.js';
import {
  loadState,
  newTouched,
  parseDirectory,
  saveDiff,
  touch,
  type Changed,
  type Touched,
} from './store.js';

export type Origin = 'ui' | 'extension' | 'ai' | 'import' | 'capture' | 'sync' | 'system';

export interface ChangeBatch {
  readonly aclVersion: number;
  readonly seq: number;
  readonly groupId: string;
  readonly entities: readonly Changed[];
}

export interface PipelineDeps {
  readonly db: Db;
  readonly ids: IdGenerator;
  readonly now: () => Instant;
  /** Called after a successful commit. */
  readonly publish: (batch: ChangeBatch) => void;
}

export type PipelineError = DomainError;

function aclRelevant(ops: readonly Operation[]): boolean {
  return ops.some(
    (o) =>
      o.kind.startsWith('grant.') ||
      o.kind === 'directory.move' ||
      o.kind === 'directory.delete' ||
      o.kind === 'directory.restore' ||
      o.kind === 'directory.create',
  );
}

function allDirectories(db: Db): Directory[] {
  return db.all('SELECT json FROM directories').map((r) => parseDirectory(r.json));
}

function validateEntities(
  db: Db,
  before: OpsState,
  after: OpsState,
  touched: Touched,
): PipelineError | undefined {
  for (const id of touched.items) {
    const item = after.items.get(id);
    if (item === undefined || before.items.get(id) === item) continue;
    const r = ItemSchema.safeParse(item);
    if (!r.success) {
      return domainError(
        'VALIDATION_FAILED',
        r.error.issues[0]?.message ?? 'The item is not valid.',
        {
          itemId: id,
          path: r.error.issues[0]?.path.join('.'),
        },
      );
    }
    if (item.directoryId !== null) {
      const inBatch = after.directories.get(item.directoryId);
      const deletedAt =
        inBatch === undefined
          ? db.get('SELECT deleted_at AS d FROM directories WHERE id = ?', [item.directoryId])
          : { d: inBatch.deletedAt ?? null };
      if (deletedAt?.d !== null && item.deletedAt === undefined) {
        return domainError('NOT_FOUND', 'The directory does not exist.', {
          directoryId: item.directoryId,
        });
      }
    }
  }
  for (const id of touched.directories) {
    const d = after.directories.get(id);
    if (d === undefined || before.directories.get(id) === d) continue;
    const r = DirectorySchema.safeParse(d);
    if (!r.success) {
      return domainError(
        'VALIDATION_FAILED',
        r.error.issues[0]?.message ?? 'The directory is not valid.',
        { directoryId: id },
      );
    }
  }
  return undefined;
}

/** Checks tree rules against the directory set as it stands before each operation. */
function validateTree(db: Db, ops: readonly Operation[]): PipelineError | undefined {
  if (!ops.some((o) => o.entity.type === 'directory')) return undefined;
  let dirs = new Map(allDirectories(db).map((d) => [d.id, d] as const));
  for (const op of ops) {
    const tree = treeOf([...dirs.values()]);
    if (op.kind === 'directory.create') {
      const r = validateCreate(tree, {
        parentId: op.payload.directory.parentId,
        name: op.payload.directory.name,
      });
      if (!r.ok) return r.error;
      dirs = new Map(dirs).set(op.payload.directory.id, op.payload.directory);
    } else if (op.kind === 'directory.rename') {
      const r = validateRename(tree, op.entity.id as Directory['id'], op.payload.to);
      if (!r.ok) return r.error;
      const d = dirs.get(op.entity.id as Directory['id']);
      if (d !== undefined) dirs = new Map(dirs).set(d.id, { ...d, name: op.payload.to });
    } else if (op.kind === 'directory.move') {
      const r = validateMove(tree, op.entity.id as Directory['id'], op.payload.to);
      if (!r.ok) return r.error;
      const d = dirs.get(op.entity.id as Directory['id']);
      if (d !== undefined) dirs = new Map(dirs).set(d.id, { ...d, parentId: op.payload.to });
    }
  }
  return undefined;
}

export interface ApplyOptions {
  readonly origin: Origin;
  /** Uninstalling an extension hands its locked items back to the owner. Nothing else sets this. */
  readonly unlock?: boolean;
  /** Runs inside the transaction after the entities are written (undo bookkeeping). */
  readonly inTx?: (db: Db) => void;
  /**
   * Required for any non-owner actor. Runs INSIDE the write transaction against the state the
   * operations will change, so a revocation committed a moment earlier is always seen (G7).
   */
  readonly authorize?: (
    db: Db,
    before: OpsState,
    ops: readonly Operation[],
  ) => PipelineError | undefined;
}

/** The item an alert or recurrence-exception operation belongs to. */
function ownerItemOf(op: Operation): string | undefined {
  if (op.kind === 'alert.upsert') return op.payload.after.itemId;
  if (op.kind === 'alert.remove') return op.payload.entity.itemId;
  if (op.kind === 'exception.upsert') return op.payload.after.seriesId;
  if (op.kind === 'exception.remove') return op.payload.entity.seriesId;
  return undefined;
}

export interface Applied {
  readonly batch: ChangeBatch;
  readonly groupId: string;
}

/**
 * Applies `ops` atomically. The caller built them with `OpBuilder` (so `baseRevision` carries the
 * revision the author saw). Non-owner actors must pass `opts.authorize`, which runs in the transaction.
 */
export function applyOperations(
  deps: PipelineDeps,
  actor: Principal,
  ops: readonly Operation[],
  opts: ApplyOptions,
): Result<Applied> {
  if (ops.length === 0) return err(domainError('OP_INVALID', 'There is nothing to apply.'));
  if (actor.type !== 'user' && opts.authorize === undefined) {
    return err(domainError('ACL_DENIED', 'Only the owner can change data through this path.'));
  }
  const { db } = deps;
  const first = ops[0];
  if (first === undefined) return err(domainError('OP_INVALID', 'There is nothing to apply.'));
  for (const op of ops) {
    if (op.groupId !== first.groupId) {
      return err(domainError('OP_INVALID', 'All operations in one call share a group.'));
    }
    if (op.kind === 'item.create' && !ItemSchema.safeParse(op.payload.item).success) {
      return err(
        domainError('VALIDATION_FAILED', 'The item is not valid.', { itemId: op.entity.id }),
      );
    }
  }

  let applied: Applied;
  try {
    applied = db.immediate((): Applied => {
      const treeError = validateTree(db, ops);
      if (treeError !== undefined) throw new Rollback(treeError);

      const touched = newTouched();
      for (const op of ops) touch(touched, op);
      const before = loadState(db, touched);
      const denied = opts.authorize?.(db, before, ops);
      if (denied !== undefined) throw new Rollback(denied);
      // Alert and exception operations do not load their item; the checks below need it.
      const owners = new Map(before.items);
      for (const op of ops) {
        const id = ownerItemOf(op);
        const it = id === undefined || owners.has(id) ? undefined : getItem(db, id);
        if (it !== undefined) owners.set(it.id, it);
      }
      if (opts.origin !== 'sync' && opts.unlock !== true) {
        const locked = lockViolation(actor, { ...before, items: owners }, ops);
        if (locked !== undefined) throw new Rollback(locked);
      }
      const after = reduceAll(before, ops);
      if (!after.ok) throw new Rollback(after.error);
      const invalid = validateEntities(db, before, after.value, touched);
      if (invalid !== undefined) throw new Rollback(invalid);

      const changes = saveDiff(db, touched, before, after.value);
      const at = deps.now();
      for (const op of ops) {
        db.run(
          `INSERT INTO oplog(op_id, group_id, origin, entity_type, entity_id, kind, actor, created_at, op_json)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          [
            op.opId,
            op.groupId,
            opts.origin,
            op.entity.type,
            op.entity.id,
            op.kind,
            JSON.stringify(op.actor),
            op.createdAt,
            JSON.stringify(op),
          ],
        );
        // Provided events stay on this device, and so does everything done to them.
        const id = op.entity.type === 'item' ? op.entity.id : ownerItemOf(op);
        const about = id === undefined ? undefined : (after.value.items.get(id) ?? owners.get(id));
        if (opts.origin !== 'sync' && (about === undefined || !isProvided(about)))
          db.run('INSERT INTO outbox(op_id, created_at) VALUES (?,?)', [op.opId, at]);
      }
      let acl = Number(db.get('SELECT value FROM meta WHERE key = ?', ['acl_version'])?.value ?? 0);
      if (aclRelevant(ops)) {
        acl += 1;
        db.run("UPDATE meta SET value = ? WHERE key = 'acl_version'", [String(acl)]);
      }
      opts.inTx?.(db);
      const seq = Number(db.get("SELECT value FROM meta WHERE key = 'seq'")?.value ?? 0) + 1;
      db.run("UPDATE meta SET value = ? WHERE key = 'seq'", [String(seq)]);
      const batch: ChangeBatch = {
        aclVersion: acl,
        seq,
        groupId: first.groupId,
        entities: changes,
      };
      return { batch, groupId: first.groupId };
    });
  } catch (e) {
    if (e instanceof Rollback) return err(e.error);
    throw e;
  }
  deps.publish(applied.batch);
  return ok(applied);
}

class Rollback extends Error {
  constructor(readonly error: PipelineError) {
    super(error.message);
  }
}
