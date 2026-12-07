/**
 * Test fixtures shared by core's tests. Builders return valid entities; override what a test
 * cares about.
 */
import type { DirectoryId, InstallationId, ItemId, UserId } from '../src/ids/ids.js';
import type { Directory } from '../src/model/entities.js';
import type { Item, ItemTemporal } from '../src/model/item.js';
import type { IanaZone, Instant, PlainDate } from '../src/time/time.js';

export const NY = 'America/New_York' as IanaZone;
export const LONDON = 'Europe/London' as IanaZone;
export const KOLKATA = 'Asia/Kolkata' as IanaZone;
export const LORD_HOWE = 'Australia/Lord_Howe' as IanaZone;
export const APIA = 'Pacific/Apia' as IanaZone;
export const UTCZ = 'UTC' as IanaZone;

export const I = (s: string): Instant => s as Instant;
export const D = (s: string): PlainDate => s as PlainDate;

/** Deterministic UUIDv7-shaped ids from a small number (for readable tests). */
export function uid(n: number): string {
  return `01900000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
}
export const itemId = (n: number): ItemId => uid(n) as ItemId;
export const dirId = (n: number): DirectoryId => uid(0x10000 + n) as DirectoryId;
export const USER = uid(0xfffff) as UserId;
export const ext = (name: string): InstallationId => `acme.${name}` as InstallationId;

export const T0 = I('2026-01-01T00:00:00Z');

export function interval(start: string, end: string, zone: IanaZone = UTCZ): ItemTemporal {
  return { shape: 'interval', start: I(start), startZone: zone, end: I(end), endZone: zone };
}

export function moment(at: string, zone: IanaZone = UTCZ): ItemTemporal {
  return { shape: 'moment', at: I(at), zone };
}

export function period(startDate: string, endDate: string): ItemTemporal {
  return {
    shape: 'calendar_period',
    startDate: D(startDate),
    endDate: D(endDate),
    granularity: 'day',
  };
}

export function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: itemId(1),
    ownerScope: { type: 'user', id: USER },
    directoryId: null,
    title: 'Dentist',
    semanticType: 'event',
    temporal: interval('2026-12-05T09:00:00Z', '2026-12-05T10:00:00Z'),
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
    ...overrides,
  };
}

export function makeDir(
  n: number,
  parent: number | null,
  name: string,
  overrides: Partial<Directory> = {},
): Directory {
  return {
    id: dirId(n),
    parentId: parent === null ? null : dirId(parent),
    name,
    kind: 'normal',
    sortKey: 'a0',
    hidden: false,
    ownerScope: { type: 'user', id: USER },
    revision: 0,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}
