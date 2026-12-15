import {
  OpBuilder,
  createUuidV7Generator,
  newOpGroupId,
  newOpId,
  type DeviceId,
  type Directory,
  type DirectoryId,
  type Instant,
  type Item,
  type ItemId,
  type UserId,
} from '@kalends/core';
import { randomBytes } from 'node:crypto';

export const ids = createUuidV7Generator({
  nowMs: () => Date.now(),
  randomBytes: (n) => new Uint8Array(randomBytes(n)),
});
const USER = '0190a000-0000-7000-8000-000000000001' as UserId;
const T0 = '2026-06-01T00:00:00Z' as Instant;

export const newId = (): string => String(ids.next());

export const builder = (now: string = T0): OpBuilder =>
  new OpBuilder({
    actor: { type: 'user', id: USER },
    deviceId: 'device' as DeviceId,
    groupId: newOpGroupId(ids),
    now: now as Instant,
    newOpId: () => newOpId(ids),
  });

export const item = (changes: Partial<Item> = {}): Item => ({
  id: newId() as ItemId,
  ownerScope: { type: 'user', id: USER },
  directoryId: null,
  title: 'Dentist',
  semanticType: 'event',
  temporal: {
    shape: 'interval',
    start: '2026-06-05T09:00:00Z' as Instant,
    end: '2026-06-05T10:00:00Z' as Instant,
    startZone: 'UTC',
    endZone: 'UTC',
  } as Item['temporal'],
  availability: 'busy',
  priority: 2,
  status: 'planned',
  tags: [],
  createdBy: { type: 'user', id: USER },
  source: { kind: 'personal' },
  managedBy: null,
  syncMode: 'none',
  metadata: {},
  revision: 0,
  createdAt: T0,
  updatedAt: T0,
  ...changes,
});

export const folder = (name: string, parentId: string | null = null): Directory => ({
  id: newId() as DirectoryId,
  parentId: parentId as DirectoryId | null,
  name,
  kind: 'normal',
  sortKey: 'a0',
  hidden: false,
  ownerScope: { type: 'user', id: USER },
  revision: 0,
  createdAt: T0,
  updatedAt: T0,
});
