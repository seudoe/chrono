import { describe, expect, it } from 'vitest';
import {
  KOLKATA,
  NY,
  T0,
  USER,
  dirId,
  ext,
  interval,
  itemId,
  makeDir,
  makeItem,
  moment,
  period,
  uid,
} from '../../test/fixtures.js';
import {
  AlertSchema,
  DirectorySchema,
  GrantSchema,
  ItemSchema,
  OverlaySchema,
  RecurrenceExceptionSchema,
  SEMANTIC_TYPES,
  STATUSES,
  STATUS_MATRIX,
  SavedViewSchema,
  TrackerLinkSchema,
  VirtualFolderSchema,
  defaultStatus,
  hasControlChars,
  isReadLevel,
  isStatusAllowed,
  limits,
  principalKey,
  readRank,
  utf8Length,
  validate,
  validateItem,
  type Item,
} from './index.js';

const codeOf = (input: unknown): string | null => {
  const r = validateItem(input);
  return r.ok ? null : r.error.code;
};
const pathsOf = (input: unknown): string[] => {
  const r = validateItem(input);
  if (r.ok || r.error.code !== 'VALIDATION_FAILED') return [];
  return (r.error.details?.issues as { path: string }[]).map((i) => i.path);
};

describe('validateItem: a valid item', () => {
  it('passes unchanged, with no warnings', () => {
    const item = makeItem();
    expect(validateItem(item)).toEqual({ ok: true, value: { item, warnings: [] } });
  });

  it('accepts every temporal shape', () => {
    expect(codeOf(makeItem({ temporal: moment('2026-12-05T09:00:00Z', KOLKATA) }))).toBeNull();
    expect(codeOf(makeItem({ temporal: period('2026-12-05', '2026-12-08') }))).toBeNull();
    // flights: different start and end zones
    expect(
      codeOf(
        makeItem({
          temporal: {
            shape: 'interval',
            start: T0,
            startZone: NY,
            end: '2026-01-01T08:00:00Z' as never,
            endZone: KOLKATA,
          },
        }),
      ),
    ).toBeNull();
  });
});

describe('status × semantic type matrix (table test)', () => {
  const cases = SEMANTIC_TYPES.flatMap((type) => STATUSES.map((status) => [type, status] as const));
  it.each(cases)('%s / %s', (type, status) => {
    const expected =
      (status === 'awaiting_update' && type !== 'tracker') ||
      (status === 'missed' && !['deadline', 'task', 'event'].includes(type)) ||
      (status === 'in_progress' && type === 'reminder')
        ? false
        : true;
    expect(isStatusAllowed(type, status)).toBe(expected);
    const temporal =
      type === 'reminder' || type === 'deadline'
        ? moment('2026-12-05T09:00:00Z')
        : interval('2026-12-05T09:00:00Z', '2026-12-05T10:00:00Z');
    expect(codeOf(makeItem({ semanticType: type, status, temporal }))).toBe(
      expected ? null : 'ITEM_INVALID_STATUS',
    );
  });

  it('every type allows its default status', () => {
    for (const t of SEMANTIC_TYPES) expect(STATUS_MATRIX[t]).toContain(defaultStatus(t));
    expect(defaultStatus('log')).toBe('completed');
    expect(defaultStatus('event')).toBe('planned');
  });
});

describe('shape rules', () => {
  it('rejects zero-length intervals', () => {
    expect(
      codeOf(makeItem({ temporal: interval('2026-12-05T09:00:00Z', '2026-12-05T09:00:00Z') })),
    ).toBe('ITEM_ZERO_DURATION');
  });

  it('reports readable messages, not zod defaults', () => {
    const msgs = (input: unknown): string[] => {
      const r = validateItem(input);
      return r.ok
        ? []
        : ((r.error.details?.issues ?? []) as { message: string }[]).map((i) => i.message);
    };
    expect(
      msgs(makeItem({ temporal: interval('2026-12-05T10:00:00Z', '2026-12-05T09:00:00Z') })),
    ).toEqual(['Interval end is before its start']);
    expect(msgs(makeItem({ source: { kind: 'extension' } }))).toEqual([
      'Extension items need source.extensionId',
    ]);
    expect(msgs(makeItem({ title: ' x' }))).toEqual(['Must not start or end with whitespace']);
    expect(msgs(makeItem({ createdAt: 'nope' as never }))).toEqual([
      'Expected a canonical UTC instant (e.g. 2026-12-05T09:30:00Z)',
    ]);
    expect(msgs(makeItem({ tags: ['a', 'A'] }))).toEqual([
      'Tags must be unique (case-insensitive)',
    ]);
  });

  it('rejects reversed ranges', () => {
    expect(
      pathsOf(makeItem({ temporal: interval('2026-12-05T10:00:00Z', '2026-12-05T09:00:00Z') })),
    ).toEqual(['temporal.end']);
    expect(pathsOf(makeItem({ temporal: period('2026-12-05', '2026-12-05') }))).toEqual([
      'temporal.endDate',
    ]);
  });

  it('reminders must be moments', () => {
    expect(codeOf(makeItem({ semanticType: 'reminder' }))).toBe('ITEM_INVALID_SHAPE');
    expect(
      codeOf(makeItem({ semanticType: 'reminder', temporal: moment('2026-12-05T09:00:00Z') })),
    ).toBeNull();
  });

  it('deadlines: moment ok, interval flagged, period rejected', () => {
    expect(
      codeOf(makeItem({ semanticType: 'deadline', temporal: moment('2026-12-05T09:00:00Z') })),
    ).toBeNull();
    const r = validateItem(makeItem({ semanticType: 'deadline' }));
    expect(r.ok && r.value.warnings).toEqual([{ code: 'deadline-interval' }]);
    expect(
      codeOf(makeItem({ semanticType: 'deadline', temporal: period('2026-12-05', '2026-12-06') })),
    ).toBe('ITEM_INVALID_SHAPE');
  });

  it('flags fixed-offset zones from zone-less imports', () => {
    const r = validateItem(
      makeItem({ temporal: moment('2026-12-05T09:00:00Z', 'Etc/GMT-5' as never) }),
    );
    expect(r.ok && r.value.warnings).toEqual([{ code: 'fixed-offset-zone', zone: 'Etc/GMT-5' }]);
  });
});

describe('field rules', () => {
  it.each<[string, Partial<Item> | Record<string, unknown>, string]>([
    ['empty title', { title: '' }, 'title'],
    ['untrimmed title', { title: ' Dentist' }, 'title'],
    ['title with newline', { title: 'a\nb' }, 'title'],
    ['title too long', { title: 'x'.repeat(limits.titleMaxLength + 1) }, 'title'],
    [
      'description too long',
      { description: 'x'.repeat(limits.descriptionMaxLength + 1) },
      'description',
    ],
    ['non-http url', { url: 'javascript:alert(1)' }, 'url'],
    ['priority 5', { priority: 5 }, 'priority'],
    ['duplicate tags ignoring case', { tags: ['Work', 'work'] }, 'tags'],
    ['too many tags', { tags: Array.from({ length: 51 }, (_, i) => `t${String(i)}`) }, 'tags'],
    ['uppercase colour', { color: '#FFAA00' }, 'color'],
    ['non-canonical instant', { createdAt: '2026-01-01T00:00:00.000Z' }, 'createdAt'],
    [
      'offset instead of zone',
      { temporal: { shape: 'moment', at: T0, zone: '+05:30' } },
      'temporal.zone',
    ],
    ['bad id', { id: 'not-a-uuid' }, 'id'],
    ['unknown field', { mood: 'happy' }, ''],
    ['actual end before start', { actual: { start: '2026-01-02T00:00:00Z', end: T0 } }, 'actual'],
    [
      'extension item without extension id',
      { source: { kind: 'extension' } },
      'source.extensionId',
    ],
    [
      'personal item with extension id',
      { source: { kind: 'personal', extensionId: ext('x') } },
      'source.extensionId',
    ],
    ['calendar duration effort ok but junk not', { estimatedEffort: '2 hours' }, 'estimatedEffort'],
    [
      'interval recurrence below a millisecond grammar',
      { recurrence: { kind: 'interval', every: 'P1D' } },
      'recurrence.every',
    ],
  ])('rejects %s', (_label, overrides, path) => {
    expect(pathsOf({ ...makeItem(), ...overrides })).toContain(path);
  });

  it('accepts multiline descriptions and valid optional fields', () => {
    expect(
      codeOf(
        makeItem({
          description: 'Line 1\n\tLine 2',
          location: 'Room 4',
          url: 'https://example.com/x?y=1',
          color: '#ffaa00',
          estimatedEffort: 'PT2H' as never,
          tags: ['work', 'Health'],
          actual: { start: T0, end: T0, outcome: 'done' },
          recurrence: { kind: 'rule', rrule: 'FREQ=WEEKLY', skip: 'omit' },
        }),
      ),
    ).toBeNull();
  });

  it('caps metadata per namespace at 16 KB (UTF-8 bytes)', () => {
    const fits = {
      visibility: 'public',
      data: 'x'.repeat(limits.metadataMaxBytesPerNamespace - 40),
    };
    expect(codeOf(makeItem({ metadata: { 'acme.github': fits } as never }))).toBeNull();
    const big = { visibility: 'public', data: 'é'.repeat(limits.metadataMaxBytesPerNamespace / 2) };
    expect(pathsOf(makeItem({ metadata: { 'acme.github': big } as never }))).toEqual([
      'metadata.acme.github',
    ]);
  });

  it('metadata namespaces are core or publisher.name; values are JSON', () => {
    expect(
      codeOf(
        makeItem({
          metadata: { core: { visibility: 'private', data: { ics: { x: [1, null, true] } } } },
        }),
      ),
    ).toBeNull();
    expect(
      pathsOf(makeItem({ metadata: { Bad: { visibility: 'private', data: 1 } } as never })),
    ).toContain('metadata.Bad');
    expect(
      pathsOf(makeItem({ metadata: { core: { visibility: 'private', data: Number.NaN } } })),
    ).toContain('metadata.core.data');
  });

  it('never throws on garbage input', () => {
    for (const junk of [null, undefined, 42, 'item', [], { temporal: null }]) {
      expect(codeOf(junk)).toBe('VALIDATION_FAILED');
    }
  });
});

describe('recurrence exceptions', () => {
  const base = { seriesId: itemId(1), recurrenceId: T0, revision: 0 };
  it('override carries override; cancellation does not', () => {
    expect(validate(RecurrenceExceptionSchema, { ...base, kind: 'cancelled' }).ok).toBe(true);
    expect(
      validate(RecurrenceExceptionSchema, {
        ...base,
        kind: 'override',
        override: { title: 'Moved' },
      }).ok,
    ).toBe(true);
    expect(validate(RecurrenceExceptionSchema, { ...base, kind: 'override' }).ok).toBe(false);
    expect(
      validate(RecurrenceExceptionSchema, { ...base, kind: 'cancelled', override: {} }).ok,
    ).toBe(false);
  });

  it('only overridable fields may be overridden', () => {
    expect(
      validate(RecurrenceExceptionSchema, {
        ...base,
        kind: 'override',
        override: { directoryId: null },
      }).ok,
    ).toBe(false);
  });

  it('recurrenceId may be a date for date series', () => {
    expect(
      validate(RecurrenceExceptionSchema, {
        ...base,
        recurrenceId: '2026-12-05',
        kind: 'cancelled',
      }).ok,
    ).toBe(true);
  });
});

describe('other entities', () => {
  it('directories: names, mounts, self-parent', () => {
    expect(validate(DirectorySchema, makeDir(1, null, 'Career')).ok).toBe(true);
    expect(validate(DirectorySchema, makeDir(1, null, 'a/b')).ok).toBe(false);
    expect(validate(DirectorySchema, makeDir(1, null, 'Contests', { kind: 'mount' })).ok).toBe(
      false,
    );
    expect(
      validate(
        DirectorySchema,
        makeDir(1, null, 'Contests', { kind: 'mount', mountInstallationId: ext('cf') }),
      ).ok,
    ).toBe(true);
    expect(validate(DirectorySchema, makeDir(1, 1, 'Loop')).ok).toBe(false);
    expect(validate(DirectorySchema, makeDir(1, null, 'X', { sortKey: 'a0' })).ok).toBe(true);
    expect(validate(DirectorySchema, makeDir(1, null, 'X', { sortKey: 'a' })).ok).toBe(false);
    expect(validate(DirectorySchema, makeDir(1, null, 'X', { sortKey: 'a-' })).ok).toBe(false);
  });

  it('tracker links cannot self-link', () => {
    expect(
      validate(TrackerLinkSchema, {
        trackerId: itemId(1),
        itemId: itemId(2),
        sortKey: 'a0',
        role: 'interview',
      }).ok,
    ).toBe(true);
    expect(
      validate(TrackerLinkSchema, { trackerId: itemId(1), itemId: itemId(1), sortKey: 'a0' }).ok,
    ).toBe(false);
  });

  it('overlays', () => {
    expect(
      validate(OverlaySchema, { userId: USER, itemId: itemId(1), hidden: false, priority: 3 }).ok,
    ).toBe(true);
  });

  it('alerts: extension alerts carry an installation id; channels unique', () => {
    const alert = {
      id: uid(9),
      itemId: itemId(1),
      trigger: { type: 'relative', anchor: 'start', offset: '-PT15M' },
      source: 'user',
      channels: ['desktop'],
      persistent: false,
      enabled: true,
    };
    expect(validate(AlertSchema, alert).ok).toBe(true);
    expect(validate(AlertSchema, { ...alert, source: 'extension' }).ok).toBe(false);
    expect(
      validate(AlertSchema, { ...alert, source: 'extension', installationId: ext('cf') }).ok,
    ).toBe(true);
    expect(validate(AlertSchema, { ...alert, channels: ['desktop', 'desktop'] }).ok).toBe(false);
    expect(validate(AlertSchema, { ...alert, channels: [] }).ok).toBe(false);
    expect(validate(AlertSchema, { ...alert, trigger: { type: 'absolute', at: T0 } }).ok).toBe(
      true,
    );
  });

  it('saved views: nDays only for ndays, 2..14', () => {
    const v = {
      id: uid(5),
      name: 'Work',
      directorySelection: [dirId(1)],
      includeDescendants: true,
      view: 'ndays',
      nDays: 3,
    };
    expect(validate(SavedViewSchema, v).ok).toBe(true);
    expect(validate(SavedViewSchema, { ...v, nDays: 15 }).ok).toBe(false);
    expect(validate(SavedViewSchema, { ...v, view: 'week' }).ok).toBe(false);
    expect(
      validate(SavedViewSchema, { ...v, view: 'week', nDays: undefined, directorySelection: 'all' })
        .ok,
    ).toBe(true);
  });

  it('virtual folders need a query', () => {
    expect(
      validate(VirtualFolderSchema, {
        id: uid(6),
        name: 'Overdue',
        query: 'is:overdue',
        sortKey: 'a0',
      }).ok,
    ).toBe(true);
    expect(
      validate(VirtualFolderSchema, { id: uid(6), name: 'Overdue', query: '', sortKey: 'a0' }).ok,
    ).toBe(false);
  });

  it('grants: root, directory and item resources', () => {
    const g = {
      id: uid(7),
      principal: { type: 'ai' },
      resource: { type: 'root' },
      level: 'read_full',
      effect: 'allow',
      grantedBy: { type: 'user', id: USER },
      grantedAt: T0,
    };
    expect(validate(GrantSchema, g).ok).toBe(true);
    expect(validate(GrantSchema, { ...g, resource: { type: 'directory', id: dirId(1) } }).ok).toBe(
      true,
    );
    expect(validate(GrantSchema, { ...g, resource: { type: 'root', id: dirId(1) } }).ok).toBe(
      false,
    );
    expect(
      validate(GrantSchema, { ...g, principal: { type: 'installation', id: 'Bad Id' } }).ok,
    ).toBe(false);
  });
});

describe('helpers', () => {
  it('principalKey', () => {
    expect(principalKey({ type: 'ai' })).toBe('ai');
    expect(principalKey({ type: 'installation', id: ext('cf') })).toBe('installation:acme.cf');
  });

  it('read levels', () => {
    expect(isReadLevel('read_basic')).toBe(true);
    expect(isReadLevel('update')).toBe(false);
    expect(readRank('discover')).toBeLessThan(readRank('read_full'));
  });

  it('utf8Length and control chars', () => {
    expect(utf8Length('aé€😀')).toBe(1 + 2 + 3 + 4);
    expect(hasControlChars('a\u0007')).toBe(true);
    expect(hasControlChars('a\nb')).toBe(true);
    expect(hasControlChars('a\nb', true)).toBe(false);
    expect(hasControlChars('a\u0085', true)).toBe(true);
  });

  it('ItemSchema parse is the identity on valid data', () => {
    const item = makeItem({ tags: ['x'], description: 'd' });
    expect(ItemSchema.parse(item)).toEqual(item);
  });
});
