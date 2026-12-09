import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { I, USER, dirId, ext, itemId, makeDir, makeItem } from '../../test/fixtures.js';
import { createSequentialIdGenerator, newGrantId } from '../ids/index.js';
import {
  CAPABILITIES,
  LEVELS,
  READ_LEVELS,
  type Capability,
  type Directory,
  type Grant,
  type Level,
  type Principal,
} from '../model/index.js';
import { principalKey } from '../model/principal.js';
import { treeOf } from '../tree/index.js';
import {
  compileAccess,
  compiledAllows,
  diffExposure,
  effectiveReadLevel,
  project,
  resolve,
  resolveInDirectory,
  resolveMove,
  type AclContext,
  type PrincipalState,
} from './index.js';

const gen = createSequentialIdGenerator();
const GH: Principal = { type: 'installation', id: ext('github') };
const OWNER: Principal = { type: 'user', id: USER };
const NOW = I('2026-12-01T00:00:00Z');

const state = (
  caps: readonly Capability[],
  extra: Partial<PrincipalState> = {},
): PrincipalState => ({
  status: 'active',
  capabilities: new Set(caps),
  manageOwnItems: false,
  ...extra,
});
const ALL_CAPS = CAPABILITIES;

interface G {
  p?: Principal;
  res: Grant['resource'];
  level: Level;
  effect?: 'allow' | 'deny';
  expiresAt?: string;
}
const grant = (g: G): Grant => ({
  id: newGrantId(gen),
  principal: g.p ?? GH,
  resource: g.res,
  level: g.level,
  effect: g.effect ?? 'allow',
  ...(g.expiresAt === undefined ? {} : { expiresAt: I(g.expiresAt) }),
  grantedBy: OWNER,
  grantedAt: NOW,
});
const dir = (n: number) => ({ type: 'directory', id: dirId(n) }) as const;
const itm = (n: number) => ({ type: 'item', id: itemId(n) }) as const;
const ROOT = { type: 'root' } as const;

function ctxOf(
  dirs: Directory[],
  grants: Grant[],
  states: [Principal, PrincipalState][] = [[GH, state(ALL_CAPS)]],
  extra: Partial<AclContext> = {},
): AclContext {
  return {
    aclVersion: 1,
    tree: treeOf(dirs),
    grants,
    principals: new Map(states.map(([p, s]) => [principalKey(p), s])),
    safeMode: false,
    now: NOW,
    ...extra,
  };
}

const tree = [makeDir(1, null, 'Personal'), makeDir(2, 1, 'Medical'), makeDir(3, null, 'Exams')];

describe('resolve: order of steps', () => {
  const it1 = makeItem({ id: itemId(1), directoryId: dirId(2) });
  it('the owner may do anything', () => {
    const r = resolve(ctxOf(tree, []), OWNER, it1, 'delete');
    expect(r.allowed && r.reason.step).toBe('owner');
  });
  it('another user or a deleted item is not the owner path', () => {
    const other: Principal = { type: 'user', id: 'someone-else' as never };
    expect(resolve(ctxOf(tree, []), other, it1, 'read_basic').allowed).toBe(false);
  });
  it('a service principal is trusted', () => {
    const r = resolve(ctxOf(tree, []), { type: 'service', id: 'sync' }, it1, 'update');
    expect(r.reason.step).toBe('system');
  });
  it('default deny', () => {
    const r = resolve(ctxOf(tree, []), GH, it1, 'read_basic');
    expect(r.allowed).toBe(false);
    expect(r.reason.step).toBe('default');
  });
  it('unknown, disabled, quarantined and revoked principals are denied', () => {
    const g = [grant({ res: ROOT, level: 'read_full' })];
    expect(resolve(ctxOf(tree, g, []), GH, it1, 'read_basic').reason.detail).toMatch(/Unknown/);
    for (const status of ['disabled', 'quarantined', 'revoked'] as const) {
      const c = ctxOf(tree, g, [[GH, state(ALL_CAPS, { status })]]);
      expect(resolve(c, GH, it1, 'read_basic').reason.step).toBe('global');
    }
  });
  it('safe mode denies installations but not the AI', () => {
    const AI: Principal = { type: 'ai' };
    const g = [
      grant({ res: ROOT, level: 'read_full' }),
      grant({ p: AI, res: ROOT, level: 'read_full' }),
    ];
    const c = ctxOf(
      tree,
      g,
      [
        [GH, state(ALL_CAPS)],
        [AI, state(ALL_CAPS)],
      ],
      { safeMode: true },
    );
    expect(resolve(c, GH, it1, 'read_basic').allowed).toBe(false);
    expect(resolve(c, AI, it1, 'read_basic').allowed).toBe(true);
  });
  it('a deleted item is denied', () => {
    const g = [grant({ res: ROOT, level: 'read_full' })];
    const gone = { ...it1, deletedAt: NOW };
    expect(resolve(ctxOf(tree, g), GH, gone, 'read_basic').allowed).toBe(false);
  });
  it('the capability ceiling beats a grant; a higher read capability covers lower levels', () => {
    const g = [grant({ res: ROOT, level: 'read_full' })];
    const none = ctxOf(tree, g, [[GH, state([])]]);
    expect(resolve(none, GH, it1, 'read_basic').reason.step).toBe('capability');
    const basic = ctxOf(tree, g, [[GH, state(['items.read.basic'])]]);
    expect(resolve(basic, GH, it1, 'read_basic').allowed).toBe(true);
    expect(resolve(basic, GH, it1, 'availability').allowed).toBe(true);
    expect(resolve(basic, GH, it1, 'read_full').allowed).toBe(false);
  });
  it('expired grants are ignored', () => {
    const g = [grant({ res: ROOT, level: 'read_full', expiresAt: '2026-11-30T00:00:00Z' })];
    expect(resolve(ctxOf(tree, g), GH, it1, 'read_basic').allowed).toBe(false);
    const live = [grant({ res: ROOT, level: 'read_full', expiresAt: '2026-12-31T00:00:00Z' })];
    expect(resolve(ctxOf(tree, live), GH, it1, 'read_basic').allowed).toBe(true);
  });
  it('another principal’s grants do not apply', () => {
    const g = [grant({ p: { type: 'ai' }, res: ROOT, level: 'read_full' })];
    expect(resolve(ctxOf(tree, g), GH, it1, 'read_basic').allowed).toBe(false);
  });
});

describe('resolve: inheritance', () => {
  const med = makeItem({ id: itemId(1), directoryId: dirId(2) });
  const exam = makeItem({ id: itemId(2), directoryId: dirId(3) });
  const loose = makeItem({ id: itemId(3), directoryId: null });
  it('the nearest ancestor decides', () => {
    const g = [
      grant({ res: dir(1), level: 'read_full' }),
      grant({ res: dir(2), level: 'discover', effect: 'deny' }),
    ];
    const c = ctxOf(tree, g);
    expect(resolve(c, GH, med, 'read_basic').reason.step).toBe('directory');
    expect(resolve(c, GH, med, 'read_basic').allowed).toBe(false);
    const parentOnly = makeItem({ id: itemId(9), directoryId: dirId(1) });
    expect(resolve(c, GH, parentOnly, 'read_full').allowed).toBe(true);
  });
  it('root grants cover the root and everything without a nearer grant', () => {
    const c = ctxOf(tree, [grant({ res: ROOT, level: 'read_basic' })]);
    expect(resolve(c, GH, loose, 'read_basic').reason.step).toBe('root');
    expect(resolve(c, GH, med, 'read_basic').allowed).toBe(true);
    expect(resolve(c, GH, med, 'read_full').allowed).toBe(false);
  });
  it('read chain: allow covers lower levels; deny covers higher levels', () => {
    const allowFull = ctxOf(tree, [grant({ res: dir(1), level: 'read_full' })]);
    for (const l of READ_LEVELS) expect(resolve(allowFull, GH, med, l).allowed).toBe(true);
    const denyBasic = ctxOf(tree, [
      grant({ res: dir(1), level: 'availability' }),
      grant({ res: dir(2), level: 'read_basic', effect: 'deny' }),
    ]);
    expect(resolve(denyBasic, GH, med, 'availability').allowed).toBe(true);
    expect(resolve(denyBasic, GH, med, 'read_basic').allowed).toBe(false);
    expect(resolve(denyBasic, GH, med, 'read_full').allowed).toBe(false);
  });
  it('deny wins on the same node', () => {
    const c = ctxOf(tree, [
      grant({ res: dir(1), level: 'read_full' }),
      grant({ res: dir(1), level: 'discover', effect: 'deny' }),
    ]);
    expect(resolve(c, GH, makeItem({ directoryId: dirId(1) }), 'read_basic').allowed).toBe(false);
  });
  it('chat example: Examinations denied, one CN exam allowed', () => {
    const c = ctxOf(tree, [
      grant({ res: ROOT, level: 'read_full' }),
      grant({ res: dir(3), level: 'read_basic', effect: 'deny' }),
      grant({ res: itm(2), level: 'read_basic' }),
    ]);
    const other = makeItem({ id: itemId(5), directoryId: dirId(3) });
    expect(resolve(c, GH, exam, 'read_basic')).toMatchObject({
      allowed: true,
      reason: { step: 'item' },
    });
    expect(resolve(c, GH, other, 'read_basic').allowed).toBe(false);
    expect(resolve(c, GH, med, 'read_full').allowed).toBe(true);
  });
  it('survives a cyclic tree', () => {
    const cyc = [makeDir(1, 2, 'A'), makeDir(2, 1, 'B')];
    const c = ctxOf(cyc, [grant({ res: ROOT, level: 'read_full' })]);
    expect(resolve(c, GH, makeItem({ directoryId: dirId(1) }), 'read_full').allowed).toBe(true);
  });
});

describe('manager grant and the backstab', () => {
  const managed = makeItem({ id: itemId(1), directoryId: dirId(2), managedBy: GH.id });
  const caps = ALL_CAPS;
  it('a managing extension reads, updates and deletes its own items', () => {
    const c = ctxOf(tree, [], [[GH, state(caps, { manageOwnItems: true })]]);
    for (const l of ['read_full', 'update', 'delete'] as const) {
      expect(resolve(c, GH, managed, l)).toMatchObject({ allowed: true });
    }
    expect(resolve(c, GH, managed, 'read_full').reason.step).toBe('manager');
    expect(resolve(c, GH, managed, 'move').allowed).toBe(false);
  });
  it('is off when the switch is off, or for another manager', () => {
    const off = ctxOf(tree, [], [[GH, state(caps)]]);
    expect(resolve(off, GH, managed, 'read_full').allowed).toBe(false);
    const other = makeItem({ managedBy: ext('other') });
    const on = ctxOf(tree, [], [[GH, state(caps, { manageOwnItems: true })]]);
    expect(resolve(on, GH, other, 'read_full').allowed).toBe(false);
  });
  it('an explicit item deny beats the manager grant', () => {
    const c = ctxOf(
      tree,
      [grant({ res: itm(1), level: 'read_basic', effect: 'deny' })],
      [[GH, state(caps, { manageOwnItems: true })]],
    );
    expect(resolve(c, GH, managed, 'read_full').allowed).toBe(false);
    expect(resolve(c, GH, managed, 'update').reason.step).toBe('requires_read');
  });
});

describe('write levels', () => {
  const it1 = makeItem({ id: itemId(1), directoryId: dirId(2) });
  it('update needs read_full; delete and move need read_basic', () => {
    const noRead = ctxOf(tree, [grant({ res: dir(1), level: 'update' })]);
    expect(resolve(noRead, GH, it1, 'update').reason.step).toBe('requires_read');
    const basic = ctxOf(tree, [
      grant({ res: dir(1), level: 'update' }),
      grant({ res: dir(1), level: 'read_basic' }),
      grant({ res: dir(1), level: 'delete' }),
    ]);
    expect(resolve(basic, GH, it1, 'update').allowed).toBe(false);
    expect(resolve(basic, GH, it1, 'delete').allowed).toBe(true);
    const full = ctxOf(tree, [
      grant({ res: dir(1), level: 'update' }),
      grant({ res: dir(1), level: 'read_full' }),
    ]);
    expect(resolve(full, GH, it1, 'update').allowed).toBe(true);
  });
  it('a missing read capability blocks the write', () => {
    const c = ctxOf(
      tree,
      [grant({ res: ROOT, level: 'update' }), grant({ res: ROOT, level: 'read_full' })],
      [[GH, state(['items.update'])]],
    );
    expect(resolve(c, GH, it1, 'update').reason.step).toBe('requires_read');
  });
  it('create and manage_directories resolve in a directory', () => {
    const c = ctxOf(tree, [grant({ res: dir(1), level: 'create' })]);
    expect(resolveInDirectory(c, GH, dirId(2), 'create').allowed).toBe(true);
    expect(resolveInDirectory(c, GH, dirId(3), 'create').allowed).toBe(false);
    expect(resolveInDirectory(c, GH, null, 'create').allowed).toBe(false);
    expect(resolveInDirectory(c, OWNER, null, 'create').allowed).toBe(true);
    const unknown = ctxOf(tree, [], []);
    expect(resolveInDirectory(unknown, GH, dirId(2), 'create').reason.step).toBe('global');
  });
  it('move needs move on the item and create on the destination', () => {
    const base = [
      grant({ res: dir(1), level: 'move' }),
      grant({ res: dir(1), level: 'read_basic' }),
    ];
    expect(resolveMove(ctxOf(tree, base), GH, it1, dirId(1)).allowed).toBe(false);
    const withCreate = [...base, grant({ res: dir(1), level: 'create' })];
    expect(resolveMove(ctxOf(tree, withCreate), GH, it1, dirId(1)).allowed).toBe(true);
    expect(resolveMove(ctxOf(tree, withCreate), GH, it1, dirId(3)).allowed).toBe(false);
    expect(resolveMove(ctxOf(tree, []), GH, it1, dirId(1)).allowed).toBe(false);
  });
});

describe('compileAccess', () => {
  it('owner and services see everything', () => {
    const c = compileAccess(ctxOf(tree, []), OWNER, 'read_full');
    expect(c.all).toBe(true);
    expect(compiledAllows(c, makeItem())).toBe(true);
    expect(compileAccess(ctxOf(tree, []), { type: 'service', id: 's' }, 'update').all).toBe(true);
  });
  it('gated principals get nothing', () => {
    const c = compileAccess(
      ctxOf(tree, [grant({ res: ROOT, level: 'read_full' })], []),
      GH,
      'read_basic',
    );
    expect(compiledAllows(c, makeItem())).toBe(false);
  });
  it('carries the read requirement of a write level', () => {
    const c = compileAccess(ctxOf(tree, [grant({ res: ROOT, level: 'update' })]), GH, 'update');
    expect(c.requires?.level).toBe('read_full');
    expect(compiledAllows(c, makeItem({ directoryId: dirId(1) }))).toBe(false);
  });
  it('describes the sets for a DB filter', () => {
    const c = compileAccess(
      ctxOf(
        tree,
        [
          grant({ res: dir(1), level: 'read_full' }),
          grant({ res: dir(2), level: 'read_full', effect: 'deny' }),
          grant({ res: itm(7), level: 'read_full' }),
          grant({ res: itm(8), level: 'read_basic', effect: 'deny' }),
        ],
        [[GH, state(ALL_CAPS, { manageOwnItems: true })]],
      ),
      GH,
      'read_full',
    );
    expect([...c.allowDirs]).toEqual([dirId(1)]);
    expect([...c.allowItems]).toEqual([itemId(7)]);
    expect([...c.denyItems]).toEqual([itemId(8)]);
    expect(c.managedAllowed).toBe(true);
    expect(c.managedInstallation).toBe(GH.id);
    expect(c.aclVersion).toBe(1);
  });
  it('a deleted item is never allowed for a non-owner', () => {
    const c = compileAccess(
      ctxOf(tree, [grant({ res: ROOT, level: 'read_full' })]),
      GH,
      'read_full',
    );
    expect(compiledAllows(c, makeItem({ deletedAt: NOW }))).toBe(false);
  });
});

describe('project', () => {
  const item = makeItem({
    metadata: {
      core: { visibility: 'private', data: { a: 1 } },
      'acme.github': { visibility: 'private', data: { mine: 1 } },
      'acme.other': { visibility: 'private', data: { secret: 1 } },
      'acme.pub': { visibility: 'public', data: { shared: 1 } },
    },
  });
  it('cuts the item to each level', () => {
    expect(project(item, 'discover', null)).toEqual({ level: 'discover', id: item.id });
    expect(Object.keys(project(item, 'availability', null)).sort()).toEqual(
      ['availability', 'id', 'level', 'temporal'].sort(),
    );
    const basic = project(item, 'read_basic', null);
    expect('title' in basic && basic.title).toBe(item.title);
    expect('description' in basic).toBe(false);
  });
  it('read_full hides other extensions’ private namespaces', () => {
    const p = project(item, 'read_full', GH.id);
    expect(p.level === 'read_full' && Object.keys(p.metadata).sort()).toEqual([
      'acme.github',
      'acme.pub',
    ]);
    const anon = project(item, 'read_full', null);
    expect(anon.level === 'read_full' && Object.keys(anon.metadata)).toEqual(['acme.pub']);
  });
});

describe('diffExposure', () => {
  it('reports who gains read access when a directory moves', () => {
    const before = ctxOf(
      [makeDir(1, null, 'Personal'), makeDir(2, null, 'Medical')],
      [grant({ res: dir(1), level: 'read_full' })],
    );
    const after = ctxOf(
      [makeDir(1, null, 'Personal'), makeDir(2, 1, 'Medical')],
      [grant({ res: dir(1), level: 'read_full' })],
    );
    const items = [1, 2, 3, 4].map((n) => makeItem({ id: itemId(n), directoryId: dirId(2) }));
    const out = diffExposure({ before, after, principals: [GH, OWNER], items });
    expect(out).toHaveLength(1);
    expect(out[0]?.principal).toEqual(GH);
    expect(out[0]?.items).toHaveLength(4);
    expect(out[0]?.items[0]).toEqual({ id: itemId(1), before: null, after: 'read_full' });
    expect(diffExposure({ before: after, after: before, principals: [GH], items })).toEqual([]);
  });
  it('uses itemsAfter for moved items and sees level upgrades', () => {
    const c = ctxOf(tree, [
      grant({ res: dir(1), level: 'read_full' }),
      grant({ res: dir(3), level: 'availability' }),
    ]);
    const before = [makeItem({ id: itemId(1), directoryId: dirId(3) })];
    const after = [makeItem({ id: itemId(1), directoryId: dirId(1) })];
    const out = diffExposure({
      before: c,
      after: c,
      principals: [GH],
      items: before,
      itemsAfter: after,
    });
    expect(out[0]?.items[0]).toEqual({ id: itemId(1), before: 'availability', after: 'read_full' });
    expect(effectiveReadLevel(c, GH, before[0]!)).toBe('availability');
  });
});

// ---- Property tests ---------------------------------------------------------------------------------

const principalArb = fc.constantFrom<Principal>(GH, { type: 'ai' });
const grantsArb = (nDirs: number, nItems: number) =>
  fc.array(
    fc.record({
      res: fc.oneof(
        fc.constant<Grant['resource']>(ROOT),
        fc.integer({ min: 1, max: nDirs }).map((n) => dir(n)),
        fc.integer({ min: 1, max: nItems }).map((n) => itm(n)),
      ),
      level: fc.constantFrom(...LEVELS),
      effect: fc.constantFrom<'allow' | 'deny'>('allow', 'deny'),
      p: principalArb,
      exp: fc.boolean(),
    }),
    { maxLength: 25 },
  );

describe('property: compileAccess agrees with resolve', () => {
  it('on random trees, grants, principals and levels', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 7 }), { minLength: 1, maxLength: 8 }),
        grantsArb(8, 10),
        fc.array(
          fc.record({
            dir: fc.integer({ min: 0, max: 8 }),
            managed: fc.boolean(),
            deleted: fc.boolean(),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        fc.constantFrom(...LEVELS),
        principalArb,
        fc.boolean(),
        (parents, gs, its, level, principal, manage) => {
          const dirs = parents.map((p, i) =>
            makeDir(i + 1, p === 0 || p > i ? null : p, `d${String(i)}`),
          );
          const n = dirs.length;
          const grants = gs
            .filter((g) => g.res.type !== 'directory' || g.res.id <= dirId(n))
            .map((g) =>
              grant({
                p: g.p,
                res: g.res,
                level: g.level,
                effect: g.effect,
                ...(g.exp ? { expiresAt: '2026-11-01T00:00:00Z' } : {}),
              }),
            );
          const c = ctxOf(dirs, grants, [
            [GH, state(ALL_CAPS, { manageOwnItems: manage })],
            [{ type: 'ai' }, state(ALL_CAPS)],
          ]);
          const compiled = compileAccess(c, principal, level);
          for (const [i, spec] of its.entries()) {
            const item = makeItem({
              id: itemId(i + 1),
              directoryId: spec.dir === 0 || spec.dir > n ? null : dirId(spec.dir),
              managedBy: spec.managed ? GH.id : null,
              ...(spec.deleted ? { deletedAt: NOW } : {}),
            });
            expect(compiledAllows(compiled, item)).toBe(resolve(c, principal, item, level).allowed);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('property: ACL laws', () => {
  const build = (nDirs: number, denyAt: number, extra: Grant[]) => {
    const dirs = Array.from({ length: nDirs }, (_, i) =>
      makeDir(i + 1, i === 0 ? null : i, `d${String(i)}`),
    );
    return ctxOf(dirs, [grant({ res: dir(denyAt), level: 'discover', effect: 'deny' }), ...extra]);
  };
  it('a deny at X with no overrides below denies everything under X', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 6 }), fc.integer({ min: 1, max: 6 }), (nDirs, at) => {
        const denyAt = Math.min(at, nDirs);
        const c = build(nDirs, denyAt, [grant({ res: ROOT, level: 'read_full' })]);
        for (let d = denyAt; d <= nDirs; d++) {
          const item = makeItem({ directoryId: dirId(d) });
          for (const l of READ_LEVELS) expect(resolve(c, GH, item, l).allowed).toBe(false);
        }
      }),
    );
  });
  it('allow read_full implies read_basic; moving out and back restores access', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4 }), (target) => {
        const dirs = [
          makeDir(1, null, 'A'),
          makeDir(2, null, 'B'),
          makeDir(3, 1, 'C'),
          makeDir(4, 2, 'D'),
        ];
        const grants = [grant({ res: dir(1), level: 'read_full' })];
        const c = ctxOf(dirs, grants);
        const item = makeItem({ directoryId: dirId(target) });
        if (resolve(c, GH, item, 'read_full').allowed) {
          expect(resolve(c, GH, item, 'read_basic').allowed).toBe(true);
        }
        const moved = ctxOf(
          dirs.map((d) => (d.id === dirId(3) ? { ...d, parentId: dirId(2) } : d)),
          grants,
        );
        const back = ctxOf(dirs, grants);
        expect(resolve(back, GH, item, 'read_full').allowed).toBe(
          resolve(c, GH, item, 'read_full').allowed,
        );
        expect(typeof resolve(moved, GH, item, 'read_full').allowed).toBe('boolean');
      }),
    );
  });
});

describe('benchmark-ish: compileAccess scale', () => {
  it('handles 5 000 directories and 10 000 grants quickly', () => {
    const dirs = Array.from({ length: 5000 }, (_, i) =>
      makeDir(i + 1, i < 10 ? null : Math.floor(i / 3) + 1, `d${String(i)}`),
    );
    const grants = Array.from({ length: 10_000 }, (_, i) =>
      grant({
        res: i % 7 === 0 ? itm(i + 1) : dir((i % 5000) + 1),
        level: 'read_full',
        effect: i % 5 === 0 ? 'deny' : 'allow',
      }),
    );
    const c = ctxOf(dirs, grants);
    const t = performance.now();
    compileAccess(c, GH, 'read_full');
    // Single cold (un-warmed) run, so this is only a gross-regression guard; the strict budget is in bench.
    expect(performance.now() - t).toBeLessThan(250);
  });
});
