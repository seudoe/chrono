/**
 * An extension's settings, dynamic jobs and scheduled notifications. They live in `extension_kv`
 * under scopes that `storage.*` cannot name, so uninstall removes them with everything else.
 */
import { err, ok } from '@chrono/core';
import { extError, type ExtResult } from '../extensions/errors.js';
import type { Db } from './db.js';

export const MAX_DYNAMIC_JOBS = 20;
export const MAX_SCHEDULED = 50;
const MAX_SETTING_BYTES = 8 * 1024;

type Scope = 'settings' | 'jobs' | 'notify';
interface PropertySchema {
  readonly type?: string;
  readonly default?: unknown;
  readonly enum?: readonly unknown[];
  readonly minimum?: number;
  readonly maximum?: number;
  readonly maxLength?: number;
  readonly items?: { readonly type?: string };
}

function entries(db: Db, extId: string, scope: Scope): [string, unknown][] {
  return db
    .all('SELECT key, json FROM extension_kv WHERE ext_id=? AND scope=? ORDER BY key', [
      extId,
      scope,
    ])
    .map((r) => [String(r.key), JSON.parse(String(r.json)) as unknown]);
}

function put(db: Db, extId: string, scope: Scope, key: string, value: unknown): void {
  const json = JSON.stringify(value);
  db.run(
    `INSERT INTO extension_kv(ext_id, scope, key, json, size) VALUES (?,?,?,?,?)
     ON CONFLICT(ext_id, scope, key) DO UPDATE SET json=excluded.json, size=excluded.size`,
    [extId, scope, key, json, Buffer.byteLength(json)],
  );
}

function remove(db: Db, extId: string, scope: Scope, key: string): void {
  db.run('DELETE FROM extension_kv WHERE ext_id=? AND scope=? AND key=?', [extId, scope, key]);
}

// ---- settings ------------------------------------------------------------------------------------

function declared(db: Db, extId: string): Record<string, PropertySchema> {
  const row = db.get('SELECT manifest FROM installations WHERE id=?', [extId]);
  const m = row === undefined ? {} : (JSON.parse(String(row.manifest)) as Record<string, unknown>);
  const c = m.contributes as
    { settings?: { properties?: Record<string, PropertySchema> } } | undefined;
  return c?.settings?.properties ?? {};
}

/** Why `value` does not fit the declared property, or undefined when it does. */
export function settingProblem(schema: PropertySchema, value: unknown): string | undefined {
  if (Buffer.byteLength(JSON.stringify(value ?? null)) > MAX_SETTING_BYTES) return 'is too large';
  if (schema.enum !== undefined && !schema.enum.includes(value)) return 'is not an allowed choice';
  switch (schema.type) {
    case 'string':
      if (typeof value !== 'string') return 'must be text';
      return schema.maxLength !== undefined && value.length > schema.maxLength
        ? 'is too long'
        : undefined;
    case 'boolean':
      return typeof value === 'boolean' ? undefined : 'must be true or false';
    case 'number':
    case 'integer':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a number';
      if (schema.type === 'integer' && !Number.isInteger(value)) return 'must be a whole number';
      if (schema.minimum !== undefined && value < schema.minimum) return 'is too small';
      return schema.maximum !== undefined && value > schema.maximum ? 'is too large' : undefined;
    case 'array':
      return Array.isArray(value) && value.every((v) => typeof v === 'string')
        ? undefined
        : 'must be a list of text';
    case undefined:
    default:
      return 'has a type this app cannot edit';
  }
}

export function settingsAll(db: Db, extId: string): Record<string, unknown> {
  const schema = declared(db, extId);
  const saved = new Map(entries(db, extId, 'settings'));
  const out: Record<string, unknown> = {};
  for (const [key, property] of Object.entries(schema)) {
    const value = saved.get(key);
    // A value saved under an older schema falls back to the default.
    out[key] =
      value !== undefined && settingProblem(property, value) === undefined
        ? value
        : (property.default ?? null);
  }
  return out;
}

export function settingGet(db: Db, extId: string, key: string): ExtResult<unknown> {
  const all = settingsAll(db, extId);
  return Object.hasOwn(all, key)
    ? ok(all[key])
    : err(extError('NOT_FOUND', 'That setting is not declared.'));
}

export function settingUpdate(db: Db, extId: string, key: string, value: unknown): ExtResult<null> {
  const schema = declared(db, extId);
  const property = Object.hasOwn(schema, key) ? schema[key] : undefined;
  if (property === undefined) return err(extError('NOT_FOUND', 'That setting is not declared.'));
  const problem = settingProblem(property, value);
  if (problem !== undefined) {
    return err(extError('VALIDATION_FAILED', `The setting ${problem}.`));
  }
  put(db, extId, 'settings', key, value);
  return ok(null);
}

// ---- dynamic jobs --------------------------------------------------------------------------------

export interface DynamicJob {
  readonly id: string;
  readonly every: string;
  readonly requires: 'network' | 'none';
  readonly runOn: 'ac' | 'any';
}

export function jobsList(db: Db, extId: string): DynamicJob[] {
  return entries(db, extId, 'jobs').map(([, v]) => v as DynamicJob);
}

export function jobRegister(db: Db, extId: string, job: DynamicJob): ExtResult<null> {
  const have = jobsList(db, extId);
  if (!have.some((j) => j.id === job.id) && have.length >= MAX_DYNAMIC_JOBS) {
    return err(extError('QUOTA_EXCEEDED', 'This extension has too many scheduled jobs.'));
  }
  put(db, extId, 'jobs', job.id, job);
  return ok(null);
}

export function jobCancel(db: Db, extId: string, id: string): ExtResult<null> {
  remove(db, extId, 'jobs', id);
  db.run('DELETE FROM ext_jobs WHERE ext_id=? AND id=?', [extId, id]);
  return ok(null);
}

// ---- scheduled notifications ---------------------------------------------------------------------

export interface Scheduled {
  readonly key: string;
  readonly at: string;
  readonly title: string;
  readonly body?: string;
}

export function notificationList(db: Db, extId: string): Scheduled[] {
  return entries(db, extId, 'notify').map(([, v]) => v as Scheduled);
}

export function notificationSchedule(db: Db, extId: string, n: Scheduled): ExtResult<null> {
  if (Number.isNaN(Date.parse(n.at))) {
    return err(extError('VALIDATION_FAILED', 'The time is not valid.'));
  }
  const have = notificationList(db, extId);
  if (!have.some((x) => x.key === n.key) && have.length >= MAX_SCHEDULED) {
    return err(extError('QUOTA_EXCEEDED', 'Too many notifications are scheduled.'));
  }
  put(db, extId, 'notify', n.key, n);
  return ok(null);
}

export function notificationCancel(db: Db, extId: string, key: string): ExtResult<null> {
  remove(db, extId, 'notify', key);
  return ok(null);
}

/**
 * Takes what is due, at most one per extension per call (the notification rate limit also holds
 * for scheduled ones). Only active installations that still have the permission are served.
 */
export function notificationsTake(
  db: Db,
  now: number,
): { id: string; title: string; body: string }[] {
  const out: { id: string; title: string; body: string }[] = [];
  const rows = db.all("SELECT id, approved FROM installations WHERE status='active'");
  for (const r of rows) {
    const extId = String(r.id);
    if (!(JSON.parse(String(r.approved)) as string[]).includes('notifications.show')) continue;
    const due = notificationList(db, extId)
      .filter((n) => Date.parse(n.at) <= now)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
    if (due === undefined) continue;
    remove(db, extId, 'notify', due.key);
    out.push({ id: extId, title: due.title, body: due.body ?? '' });
  }
  return out;
}
