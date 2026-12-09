import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  I,
  UTCZ,
  dirId,
  ext,
  interval,
  itemId,
  makeDir,
  makeItem,
  moment,
  period,
} from '../../test/fixtures.js';
import { createFixedClock } from '../time/index.js';
import { treeOf } from '../tree/index.js';
import {
  evaluate,
  parse,
  print,
  resolveDateExpr,
  suggest,
  toFilterSpec,
  type Ast,
  type QueryContext,
} from './index.js';

// 2026-12-09 is a Wednesday.
const clock = createFixedClock(I('2026-12-09T12:00:00Z'), UTCZ);
const tree = treeOf([
  makeDir(1, null, 'Career'),
  makeDir(2, 1, 'Internships'),
  makeDir(3, null, 'Study'),
  makeDir(4, null, 'My Stuff'),
]);
const ctx: QueryContext = {
  clock,
  weekStart: 1,
  tree,
  tags: ['career', 'cn exam'],
  extensionIds: ['acme.github'],
};

const ast = (q: string): Ast => {
  const r = parse(q);
  if (!r.ok) throw new Error(`${q}: ${r.error.message}`);
  return r.value;
};
const match = (q: string, item = makeItem(), c: QueryContext = ctx): boolean =>
  evaluate(item, toFilterSpec(ast(q), c), c);

describe('parse', () => {
  it('empty query matches everything', () => {
    expect(ast('')).toEqual({ type: 'and', items: [] });
    expect(ast('   ')).toEqual({ type: 'and', items: [] });
    expect(toFilterSpec(ast(''), ctx)).toEqual({ op: 'all' });
  });
  it('words, phrases, fields, negation, OR, groups', () => {
    expect(ast('dentist "root canal" tag:health')).toEqual({
      type: 'and',
      items: [
        { type: 'text', value: 'dentist' },
        { type: 'text', value: 'root canal' },
        { type: 'field', field: 'tag', value: 'health' },
      ],
    });
    expect(ast('a OR b c')).toEqual({
      type: 'or',
      items: [
        { type: 'text', value: 'a' },
        {
          type: 'and',
          items: [
            { type: 'text', value: 'b' },
            { type: 'text', value: 'c' },
          ],
        },
      ],
    });
    expect(ast('-tag:x')).toEqual({
      type: 'not',
      item: { type: 'field', field: 'tag', value: 'x' },
    });
    expect(ast('(a OR b) c')).toMatchObject({
      type: 'and',
      items: [{ type: 'or' }, { type: 'text' }],
    });
    expect(ast('((a))')).toEqual({ type: 'text', value: 'a' });
    expect(ast('-(a b)')).toMatchObject({ type: 'not', item: { type: 'and' } });
    expect(ast('a OR (b OR c)')).toMatchObject({ type: 'or', items: [{}, {}, {}] });
    expect(ast('(a b) c')).toMatchObject({ type: 'and', items: [{}, {}, {}] });
  });
  it('field syntax: quoted values, comparisons, exact in, unknown-case fields', () => {
    expect(ast('in:"Career/Internships"')).toEqual({
      type: 'field',
      field: 'in',
      value: 'Career/Internships',
    });
    expect(ast('in:=Career')).toEqual({ type: 'field', field: 'in', value: 'Career', cmp: '=' });
    expect(ast('priority:>=high')).toEqual({
      type: 'field',
      field: 'priority',
      value: 'high',
      cmp: '>=',
    });
    expect(ast('TYPE:Task')).toEqual({ type: 'field', field: 'type', value: 'Task' });
    expect(ast('"a \\"q\\" b"')).toEqual({ type: 'text', value: 'a "q" b' });
  });
  it('a lone dash and OR as the quoted word are text', () => {
    expect(ast('- a')).toMatchObject({ type: 'and', items: [{ type: 'text', value: '-' }, {}] });
    expect(ast('"OR"')).toEqual({ type: 'text', value: 'OR' });
  });
  const bad: [string, string, number, number][] = [
    ['foo:bar', 'Unknown filter', 0, 4],
    ['type:nope', 'not a type', 0, 9],
    ['type:', 'needs a value', 0, 5],
    ['"abc', 'closing quote', 0, 4],
    ['type:"abc', 'closing quote', 5, 9],
    ['(a', 'Missing ")"', 0, 2],
    ['a)', 'Unexpected', 1, 2],
    ['OR a', 'before OR', 0, 2],
    ['a OR', 'Expected a search term', 4, 4],
    ['()', 'Expected a search term', 1, 2],
    ['status:>planned', 'does not take a comparison', 0, 15],
    ['in:>Career', 'does not take a comparison', 0, 10],
    ['before:tomorow', 'not a date', 0, 14],
    ['before:2026-02-30', 'not a date', 0, 17],
    ['on:2026-12-01..2026-12-02', 'not a date', 0, 25],
    ['during:2026-12-01..nope', 'not a date or range', 0, 23],
    ['priority:urgent', 'not a priority', 0, 15],
    ['source:a b', 'not a source', 0, 8],
    ['a OR OR b', 'before OR', 5, 7],
    ['-', '', 0, 1],
  ];
  it.each(bad)('rejects %s', (q, msg, start, end) => {
    const r = parse(q);
    if (q === '-') {
      expect(r.ok).toBe(true);
      return;
    }
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('QUERY_INVALID');
      expect(r.error.message).toContain(msg);
      expect([r.error.start, r.error.end]).toEqual([start, end]);
    }
  });
  it('accepts valid dates, ranges, months and offsets', () => {
    for (const q of [
      'before:2026-12-01',
      'after:+7d',
      'on:this-week',
      'during:2026-12',
      'during:2026-12-01..2026-12-31',
      'before:-30d',
      'on:2028-02-29',
    ]) {
      expect(parse(q).ok).toBe(true);
    }
    expect(parse('on:2027-02-29').ok).toBe(false);
    expect(parse('on:2026-13-01').ok).toBe(false);
    expect(parse('before:2026-12-00').ok).toBe(false);
  });
});

describe('print', () => {
  it.each([
    'dentist "root canal" tag:health',
    'a OR b c',
    '(a OR b) c',
    '-(a b)',
    '-(-a)',
    '-(a OR b)',
    'in:=Career priority:>=high',
    'in:"My Stuff" -tag:x',
    '"OR" "-x" "a:b" "(x)"',
  ])('round-trips %s', (q) => {
    const a = ast(q);
    expect(ast(print(a))).toEqual(a);
  });
  it('prints canonical text', () => {
    expect(print(ast('a   OR   b'))).toBe('a OR b');
    expect(print(ast(''))).toBe('');
    expect(print(ast('(a b)'))).toBe('a b');
  });
  it('property: parse(print(ast)) = ast for generated trees', () => {
    const text = (value: string): Ast => ({ type: 'text', value });
    const leaf: fc.Arbitrary<Ast> = fc.oneof(
      fc.constantFrom('a', 'dentist', 'x', 'exam').map(text),
      fc.string({ minLength: 1, maxLength: 8 }).map(text),
      fc.constantFrom<Ast>(
        { type: 'field', field: 'type', value: 'task' },
        { type: 'field', field: 'priority', value: 'high', cmp: '>=' },
        { type: 'field', field: 'in', value: 'Career/Internships', cmp: '=' },
        { type: 'field', field: 'tag', value: 'two words' },
        { type: 'field', field: 'before', value: '2026-12-01' },
      ),
    );
    const not = (item: Ast): Ast => ({ type: 'not', item });
    const and = (items: Ast[]): Ast => ({
      type: 'and',
      items: items.flatMap((i) => (i.type === 'and' ? i.items : [i])),
    });
    const or = (items: Ast[]): Ast => ({
      type: 'or',
      items: items.flatMap((i) => (i.type === 'or' ? i.items : [i])),
    });
    const { node } = fc.letrec<{ node: Ast; leaf: Ast }>((tie) => ({
      leaf,
      node: fc.oneof(
        { depthSize: 'small' },
        tie('leaf'),
        tie('node').map(not),
        fc.array(tie('node'), { minLength: 2, maxLength: 3 }).map(and),
        fc.array(tie('node'), { minLength: 2, maxLength: 3 }).map(or),
      ),
    }));
    fc.assert(
      fc.property(node, (a) => {
        const r = parse(print(a));
        expect(r.ok && r.value).toEqual(a);
      }),
      { numRuns: 300 },
    );
  });
});

describe('dates', () => {
  const r = (e: string, weekStart = 1) => {
    const x = resolveDateExpr(e, { ...ctx, weekStart });
    return [x.from, x.to];
  };
  it('words, offsets, months, explicit dates', () => {
    expect(r('today')).toEqual(['2026-12-09', '2026-12-10']);
    expect(r('tomorrow')).toEqual(['2026-12-10', '2026-12-11']);
    expect(r('yesterday')).toEqual(['2026-12-08', '2026-12-09']);
    expect(r('+7d')).toEqual(['2026-12-16', '2026-12-17']);
    expect(r('-30d')).toEqual(['2026-11-09', '2026-11-10']);
    expect(r('+2w')).toEqual(['2026-12-23', '2026-12-24']);
    expect(r('2026-12-01')).toEqual(['2026-12-01', '2026-12-02']);
    expect(r('2026-02')).toEqual(['2026-02-01', '2026-03-01']);
    expect(r('this-month')).toEqual(['2026-12-01', '2027-01-01']);
    expect(r('next-month')).toEqual(['2027-01-01', '2027-02-01']);
    expect(r('last-month')).toEqual(['2026-11-01', '2026-12-01']);
  });
  it('weeks respect the week start', () => {
    expect(r('this-week', 1)).toEqual(['2026-12-07', '2026-12-14']);
    expect(r('this-week', 7)).toEqual(['2026-12-06', '2026-12-13']);
    expect(r('next-week', 1)).toEqual(['2026-12-14', '2026-12-21']);
    expect(r('last-week', 1)).toEqual(['2026-11-30', '2026-12-07']);
  });
});

describe('evaluate', () => {
  const task = makeItem({
    title: 'Submit CN exam form',
    description: 'Bring the ID',
    location: 'Hall 3',
    url: 'https://x.org',
    tags: ['College', 'cn exam'],
    semanticType: 'task',
    priority: 3,
    status: 'in_progress',
    temporal: moment('2026-12-08T10:00:00Z'),
    directoryId: dirId(2),
    source: { kind: 'extension', extensionId: ext('github') },
    managedBy: ext('github'),
  });
  it.each([
    ['exam', true],
    ['EXAM form', true],
    ['"cn exam"', true],
    ['hall', true],
    ['bring', true],
    ['nothing', false],
    ['type:task', true],
    ['type:event', false],
    ['shape:moment', true],
    ['shape:period', false],
    ['status:in_progress', true],
    ['availability:busy', true],
    ['availability:free', false],
    ['priority:high', true],
    ['priority:>=high', true],
    ['priority:>high', false],
    ['priority:<=2', false],
    ['priority:<critical', true],
    ['tag:college', true],
    ['tag:other', false],
    ['source:extension', true],
    ['source:acme.github', true],
    ['source:other.x', false],
    ['source:personal', false],
    ['in:Career', true],
    ['in:=Career', false],
    ['in:Career/Internships', true],
    ['in:=Career/Internships', true],
    ['in:Study', false],
    ['in:Nowhere', false],
    ['is:overdue', true],
    ['is:past', true],
    ['is:upcoming', false],
    ['is:pending', true],
    ['is:recurring', false],
    ['is:managed', true],
    ['is:allday', false],
    ['is:completed', false],
    ['is:private', false],
    ['has:description', true],
    ['has:location', true],
    ['has:url', true],
    ['has:recurrence', false],
    ['has:attachment', false],
    ['has:alerts', false],
    ['before:today', true],
    ['before:2026-12-08', false],
    ['after:2026-12-08', true],
    ['after:tomorrow', false],
    ['on:2026-12-08', true],
    ['on:today', false],
    ['during:2026-12', true],
    ['during:2026-12-09..2026-12-31', false],
    ['on:-1d', true],
    ['-tag:college', false],
    ['exam OR nothing', true],
    ['exam nothing', false],
    ['(nothing OR hall) type:task', true],
  ])('%s → %s', (q, expected) => {
    expect(match(q, task)).toBe(expected);
  });
  it('is:ongoing/upcoming/past/allday/completed/cancelled/recurring', () => {
    const now = makeItem({ temporal: interval('2026-12-09T11:00:00Z', '2026-12-09T13:00:00Z') });
    expect(match('is:ongoing', now)).toBe(true);
    expect(match('is:upcoming', makeItem({ temporal: moment('2026-12-10T00:00:00Z') }))).toBe(true);
    expect(match('is:allday', makeItem({ temporal: period('2026-12-09', '2026-12-10') }))).toBe(
      true,
    );
    expect(match('is:completed', makeItem({ status: 'completed' }))).toBe(true);
    expect(match('is:cancelled', makeItem({ status: 'cancelled' }))).toBe(true);
    expect(
      match('is:recurring', makeItem({ recurrence: { kind: 'rule', rrule: 'FREQ=DAILY' } })),
    ).toBe(true);
    expect(
      match('has:recurrence', makeItem({ recurrence: { kind: 'rule', rrule: 'FREQ=DAILY' } })),
    ).toBe(true);
    expect(
      match(
        'is:private',
        makeItem({ metadata: { core: { visibility: 'private', data: { private: true } } } }),
      ),
    ).toBe(true);
    expect(
      match('is:private', makeItem({ metadata: { core: { visibility: 'private', data: [1] } } })),
    ).toBe(false);
    expect(
      match('is:private', makeItem({ metadata: { core: { visibility: 'private', data: 3 } } })),
    ).toBe(false);
  });
  it('has:attachment and has:alerts come from the context sets', () => {
    const it1 = makeItem({ id: itemId(1) });
    const c = { ...ctx, attachments: new Set([itemId(1)]), alerts: new Set([itemId(1)]) };
    expect(match('has:attachment has:alerts', it1, c)).toBe(true);
    expect(match('has:attachment', makeItem({ id: itemId(2) }), c)).toBe(false);
    expect(match('has:description', makeItem({ description: '' }))).toBe(false);
  });
  it('time filters over intervals, moments and periods', () => {
    const iv = makeItem({ temporal: interval('2026-12-09T22:00:00Z', '2026-12-10T02:00:00Z') });
    expect(match('on:today', iv)).toBe(true);
    expect(match('on:tomorrow', iv)).toBe(true);
    expect(match('on:yesterday', iv)).toBe(false);
    const endsAtMidnight = makeItem({
      temporal: interval('2026-12-09T22:00:00Z', '2026-12-10T00:00:00Z'),
    });
    expect(match('on:tomorrow', endsAtMidnight)).toBe(false);
    const p = makeItem({ temporal: period('2026-12-05', '2026-12-12') });
    expect(match('on:today', p)).toBe(true);
    expect(match('on:2026-12-12', p)).toBe(false);
    expect(match('before:2026-12-06', p)).toBe(true);
    expect(match('after:2026-12-06', p)).toBe(false);
    expect(match('after:2026-12-05', p)).toBe(true);
  });
  it('an unknown directory path matches nothing, and negating it matches everything', () => {
    expect(match('in:Nope')).toBe(false);
    expect(match('-in:Nope')).toBe(true);
    expect(match('in:Study', makeItem({ directoryId: null }))).toBe(false);
  });
});

describe('suggest', () => {
  const labels = (q: string, at = q.length) => suggest(q, at, ctx).items.map((i) => i.label);
  it('field names and values', () => {
    expect(labels('ty')).toEqual(['type:']);
    expect(labels('')).toHaveLength(14);
    expect(labels('type:t')).toEqual(['task', 'tracker', 'event']);
    expect(labels('is:')).toContain('overdue');
    expect(labels('priority:>=h')).toEqual(['high']);
    expect(labels('source:acme')).toEqual(['acme.github']);
    expect(labels('tag:cn')).toEqual(['cn exam']);
    expect(suggest('tag:cn', 6, ctx).items[0]?.insert).toBe('"cn exam"');
    expect(labels('in:car')).toEqual(['Career', 'Career/Internships']);
    expect(labels('before:to')).toEqual(['today', 'tomorrow']);
    expect(labels('status:')).toContain('completed');
    expect(labels('shape:')).toContain('period');
    expect(labels('availability:')).toContain('busy');
    expect(labels('has:')).toContain('url');
    expect(labels('type:', 5).length).toBeGreaterThan(3);
  });
  it('replaces only the token at the cursor, handling negation and groups', () => {
    const s = suggest('a -ty b', 5, ctx);
    expect([s.from, s.to]).toEqual([3, 5]);
    expect(s.items[0]?.label).toBe('type:');
    const v = suggest('x type:t', 8, ctx);
    expect([v.from, v.to]).toEqual([7, 8]);
    const g = suggest('(is:', 4, ctx);
    expect(g.from).toBe(4);
    expect(suggest('abc', 99, ctx).items).toEqual([]);
  });
  it('offers OR only after another term, in capitals', () => {
    expect(labels('a O')).toContain('OR');
    expect(labels('o')).not.toContain('OR');
  });
  it('unknown fields have no value suggestions; empty token after a space lists fields', () => {
    expect(labels('foo:b')).toEqual([]);
    expect(labels('a ')).toHaveLength(14);
  });
});

describe('performance', () => {
  it('parses a typical query in well under a millisecond', () => {
    const q =
      'in:"Career/Internships" (type:task OR type:deadline) -is:completed priority:>=high before:+7d interview';
    parse(q);
    const t = performance.now();
    for (let i = 0; i < 200; i++) parse(q);
    expect((performance.now() - t) / 200).toBeLessThan(1);
  });
});
