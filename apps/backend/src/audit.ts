/** A record of what admins did: who, what, to whom, when, and why. */
import type { Db } from './storage/index.js';

export interface AuditEntry {
  readonly at: number;
  readonly actor: string;
  readonly action: string;
  readonly target: string | null;
  readonly reason: string | null;
}

export function auditLog(
  db: Db,
  now: () => number,
): {
  write: (actor: string, action: string, target?: string, reason?: string) => Promise<void>;
  recent: (limit: number) => Promise<AuditEntry[]>;
} {
  return {
    async write(actor, action, target, reason) {
      await db.run('INSERT INTO audit_log (at, actor, action, target, reason) VALUES (?,?,?,?,?)', [
        now(),
        actor,
        action,
        target ?? null,
        reason ?? null,
      ]);
    },
    recent: async (limit) =>
      (
        await db.all(
          'SELECT at, actor, action, target, reason FROM audit_log ORDER BY id DESC LIMIT ?',
          [limit],
        )
      ).map((r) => ({
        at: Number(r.at),
        actor: String(r.actor),
        action: String(r.action),
        target: typeof r.target === 'string' ? r.target : null,
        reason: typeof r.reason === 'string' ? r.reason : null,
      })),
  };
}
