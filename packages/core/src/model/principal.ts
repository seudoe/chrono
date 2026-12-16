/**
 * Principals, capabilities, ACL levels and grants (prompt 02 §9.1). The resolution logic lives in
 * `core/acl`; this module only defines and validates the data.
 */
import { z } from 'zod';
import {
  DirectoryIdSchema,
  GrantIdSchema,
  GroupIdSchema,
  InstallationIdSchema,
  InstantSchema,
  ItemIdSchema,
  UserIdSchema,
  lineText,
} from './primitives.js';
import { limits } from './limits.js';

/** Who acts. `group` is reserved for P2. `service` = backend jobs (e.g. sync), identified by name. */
export const PrincipalSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('user'), id: UserIdSchema }).strict(),
  z.object({ type: z.literal('installation'), id: InstallationIdSchema }).strict(),
  z.object({ type: z.literal('ai') }).strict(),
  z.object({ type: z.literal('group'), id: GroupIdSchema }).strict(),
  z.object({ type: z.literal('service'), id: lineText(1, 64) }).strict(),
]);
export type Principal = z.infer<typeof PrincipalSchema>;

/** Who created an item (prompt 02 §4 `createdBy`). */
export const PrincipalRefSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('user'), id: UserIdSchema }).strict(),
  z.object({ type: z.literal('installation'), id: InstallationIdSchema }).strict(),
  z.object({ type: z.literal('ai') }).strict(),
  z.object({ type: z.literal('import') }).strict(),
  z.object({ type: z.literal('capture') }).strict(),
]);
export type PrincipalRef = z.infer<typeof PrincipalRefSchema>;

/** The read chain, lowest first. Allow at L allows every lower level; deny at L denies every higher one. */
export const READ_LEVELS = ['discover', 'availability', 'read_basic', 'read_full'] as const;
export type ReadLevel = (typeof READ_LEVELS)[number];

/** Independent (write) levels. */
export const WRITE_LEVELS = [
  'create',
  'update',
  'delete',
  'move',
  'manage_directories',
  'manage_alerts',
] as const;
export type WriteLevel = (typeof WRITE_LEVELS)[number];

export const LEVELS = [...READ_LEVELS, ...WRITE_LEVELS] as const;
export type Level = (typeof LEVELS)[number];
export const LevelSchema = z.enum(LEVELS);

export function isReadLevel(level: Level): level is ReadLevel {
  return (READ_LEVELS as readonly string[]).includes(level);
}

/** Position in the read chain (0 = discover). */
export function readRank(level: ReadLevel): number {
  return READ_LEVELS.indexOf(level);
}

/** The capability ceiling a manifest or the AI settings can grant (prompt 02 §9.1). */
export const CAPABILITIES = [
  'items.discover',
  'items.availability',
  'items.read.basic',
  'items.read.full',
  'items.create',
  'items.update',
  'items.delete',
  'items.move',
  'items.lock',
  'items.provide',
  'directories.manage',
  'alerts.manage',
  'notifications.show',
  'network',
  'scheduler.background',
  'storage',
  'secrets',
  'auth.oauth',
  'views.main',
  'views.sidebar',
  'commands',
  'attachments.read',
  'ai.invoke',
] as const;
export type Capability = (typeof CAPABILITIES)[number];
export const CapabilitySchema = z.enum(CAPABILITIES);

/** The capability that covers each ACL level. */
export const LEVEL_CAPABILITY: Readonly<Record<Level, Capability>> = {
  discover: 'items.discover',
  availability: 'items.availability',
  read_basic: 'items.read.basic',
  read_full: 'items.read.full',
  create: 'items.create',
  update: 'items.update',
  delete: 'items.delete',
  move: 'items.move',
  manage_directories: 'directories.manage',
  manage_alerts: 'alerts.manage',
};

export const GrantResourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('root') }).strict(),
  z.object({ type: z.literal('directory'), id: DirectoryIdSchema }).strict(),
  z.object({ type: z.literal('item'), id: ItemIdSchema }).strict(),
]);
export type GrantResource = z.infer<typeof GrantResourceSchema>;

/** An explicit ACL entry. "Inherit" is the absence of a grant. */
export const GrantSchema = z
  .object({
    id: GrantIdSchema,
    principal: PrincipalSchema,
    resource: GrantResourceSchema,
    level: LevelSchema,
    effect: z.enum(['allow', 'deny']),
    expiresAt: InstantSchema.optional(),
    grantedBy: PrincipalSchema,
    grantedAt: InstantSchema,
    reason: lineText(1, limits.grantReasonMaxLength).optional(),
  })
  .strict();
export type Grant = z.infer<typeof GrantSchema>;

/** Stable string key for a principal (map keys, logs). */
export function principalKey(p: Principal): string {
  return p.type === 'ai' ? 'ai' : `${p.type}:${p.id}`;
}
