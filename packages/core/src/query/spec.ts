/**
 * Turning a parsed query into a backend-neutral filter (`toFilterSpec`), evaluating it in
 * memory (`evaluate`), and completing a query as the user types (`suggest`).
 *
 * The permission filter is not part of the query: callers AND it in from `compileAccess`.
 */
import type { DirectoryId, ItemId } from '../ids/ids.js';
import type {
  Availability,
  Item,
  Priority,
  SemanticType,
  SourceKind,
  Status,
} from '../model/item.js';
import { temporalState } from '../state/state.js';
import type { Clock } from '../time/clock.js';
import { Temporal } from '../time/temporal.js';
import {
  compareInstants,
  comparePlainDates,
  startOfDay,
  type IanaZone,
  type Instant,
  type PlainDate,
  dateInZone,
} from '../time/time.js';
import { descendants, pathOf, resolvePath, type TreeSnapshot } from '../tree/tree.js';
import {
  DATE_WORDS,
  HAS_FLAGS,
  IS_FLAGS,
  OFFSET_RE,
  PRIORITY_WORDS,
  QUERY_FIELDS,
  SHAPE_NAMES,
  type Ast,
  type Cmp,
} from './ast.js';
import { AVAILABILITIES, SEMANTIC_TYPES, SOURCE_KINDS, STATUSES } from '../model/item.js';

export type IsFlag = (typeof IS_FLAGS)[number];
export type HasFlag = (typeof HAS_FLAGS)[number];
export type TimeKind = 'before' | 'after' | 'on' | 'during';

/** A backend-neutral filter: apps translate it to SQL; `evaluate` runs it in memory. */
export type FilterSpec =
  | { readonly op: 'all' }
  | { readonly op: 'none' }
  | { readonly op: 'and' | 'or'; readonly items: readonly FilterSpec[] }
  | { readonly op: 'not'; readonly item: FilterSpec }
  | { readonly op: 'text'; readonly term: string }
  | { readonly op: 'type'; readonly value: SemanticType }
  | { readonly op: 'shape'; readonly value: 'moment' | 'interval' | 'calendar_period' }
  | { readonly op: 'status'; readonly value: Status }
  | { readonly op: 'availability'; readonly value: Availability }
  | { readonly op: 'priority'; readonly cmp: Cmp; readonly value: Priority }
  | { readonly op: 'tag'; readonly value: string }
  | { readonly op: 'source'; readonly kind?: SourceKind; readonly extensionId?: string }
  | { readonly op: 'in'; readonly directoryIds: readonly DirectoryId[] }
  | { readonly op: 'is'; readonly flag: IsFlag; readonly now: Instant; readonly zone: IanaZone }
  | { readonly op: 'has'; readonly what: HasFlag }
  | {
      readonly op: 'time';
      readonly kind: TimeKind;
      /** Inclusive start date and exclusive end date, in `zone`. */
      readonly fromDate: PlainDate;
      readonly toDate: PlainDate;
      readonly from: Instant;
      readonly to: Instant;
      readonly zone: IanaZone;
    };

export interface QueryContext {
  readonly clock: Clock;
  /** First day of the week, ISO: 1 = Monday … 7 = Sunday. */
  readonly weekStart: number;
  readonly tree: TreeSnapshot;
  /** For `evaluate`: ids with an attachment / an alert (the item itself doesn't carry them). */
  readonly attachments?: ReadonlySet<ItemId>;
  readonly alerts?: ReadonlySet<ItemId>;
  /** For `suggest`. */
  readonly tags?: readonly string[];
  readonly extensionIds?: readonly string[];
}

// ---- Dates ---------------------------------------------------------------------------------------------

interface DateRange {
  readonly from: PlainDate;
  readonly to: PlainDate;
}

function plain(d: Temporal.PlainDate): PlainDate {
  return d.toString() as PlainDate;
}

/** Resolves one date expression to `[from, to)` days, with the clock's zone and week start. */
export function resolveDateExpr(expr: string, ctx: QueryContext): DateRange {
  const today = Temporal.PlainDate.from(dateInZone(ctx.clock.now(), ctx.clock.zone()));
  const day = (d: Temporal.PlainDate): DateRange => ({
    from: plain(d),
    to: plain(d.add({ days: 1 })),
  });
  const weekStart = (d: Temporal.PlainDate): Temporal.PlainDate =>
    d.subtract({ days: (d.dayOfWeek - ctx.weekStart + 7) % 7 });
  const month = (d: Temporal.PlainDate): DateRange => {
    const first = d.with({ day: 1 });
    return { from: plain(first), to: plain(first.add({ months: 1 })) };
  };
  switch (expr) {
    case 'today':
      return day(today);
    case 'tomorrow':
      return day(today.add({ days: 1 }));
    case 'yesterday':
      return day(today.subtract({ days: 1 }));
    case 'this-week':
    case 'next-week':
    case 'last-week': {
      const shift = expr === 'this-week' ? 0 : expr === 'next-week' ? 7 : -7;
      const s = weekStart(today).add({ days: shift });
      return { from: plain(s), to: plain(s.add({ days: 7 })) };
    }
    case 'this-month':
      return month(today);
    case 'next-month':
      return month(today.add({ months: 1 }));
    case 'last-month':
      return month(today.subtract({ months: 1 }));
    default:
      break;
  }
  const off = OFFSET_RE.exec(expr);
  if (off !== null) {
    const n = Number(off[2]) * (off[3] === 'w' ? 7 : 1);
    return day(off[1] === '+' ? today.add({ days: n }) : today.subtract({ days: n }));
  }
  if (/^\d{4}-\d{2}$/.test(expr)) return month(Temporal.PlainDate.from(`${expr}-01`));
  return day(Temporal.PlainDate.from(expr));
}

function resolveRange(value: string, ctx: QueryContext): DateRange {
  const parts = value.split('..');
  const a = parts[0] ?? value;
  const b = parts[1];
  if (b === undefined) return resolveDateExpr(a, ctx);
  return { from: resolveDateExpr(a, ctx).from, to: resolveDateExpr(b, ctx).to };
}

// ---- toFilterSpec -------------------------------------------------------------------------------------

const PRIORITY_VALUE: Record<string, Priority> = {
  none: 0,
  low: 1,
  normal: 2,
  high: 3,
  critical: 4,
};

function priorityOf(v: string): Priority {
  const n = /^[0-4]$/.test(v) ? Number(v) : (PRIORITY_VALUE[v.toLowerCase()] ?? 0);
  return n as Priority;
}

/** Resolves a parsed query against the clock, week start and directory tree. */
export function toFilterSpec(ast: Ast, ctx: QueryContext): FilterSpec {
  switch (ast.type) {
    case 'and':
      return ast.items.length === 0
        ? { op: 'all' }
        : { op: 'and', items: ast.items.map((i) => toFilterSpec(i, ctx)) };
    case 'or':
      return { op: 'or', items: ast.items.map((i) => toFilterSpec(i, ctx)) };
    case 'not':
      return { op: 'not', item: toFilterSpec(ast.item, ctx) };
    case 'text':
      return { op: 'text', term: ast.value };
    case 'field':
      return fieldSpec(ast.field, ast.value, ast.cmp, ctx);
  }
}

function fieldSpec(
  field: (typeof QUERY_FIELDS)[number],
  value: string,
  cmp: Cmp | undefined,
  ctx: QueryContext,
): FilterSpec {
  const v = value.toLowerCase();
  switch (field) {
    case 'type':
      return { op: 'type', value: v as SemanticType };
    case 'shape':
      return {
        op: 'shape',
        value: v === 'period' ? 'calendar_period' : (v as 'moment' | 'interval'),
      };
    case 'status':
      return { op: 'status', value: v as Status };
    case 'availability':
      return { op: 'availability', value: v as Availability };
    case 'priority':
      return { op: 'priority', cmp: cmp ?? '=', value: priorityOf(v) };
    case 'tag':
      return { op: 'tag', value: v };
    case 'source':
      return (SOURCE_KINDS as readonly string[]).includes(v)
        ? { op: 'source', kind: v as SourceKind }
        : { op: 'source', extensionId: v };
    case 'is':
      return { op: 'is', flag: v as IsFlag, now: ctx.clock.now(), zone: ctx.clock.zone() };
    case 'has':
      return { op: 'has', what: v as HasFlag };
    case 'in': {
      const id = resolvePath(ctx.tree, value);
      if (id === undefined || id === null) return { op: 'none' };
      return { op: 'in', directoryIds: cmp === '=' ? [id] : [id, ...descendants(ctx.tree, id)] };
    }
    case 'before':
    case 'after':
    case 'on':
    case 'during': {
      const r = resolveRange(v, ctx);
      const zone = ctx.clock.zone();
      return {
        op: 'time',
        kind: field,
        fromDate: r.from,
        toDate: r.to,
        from: startOfDay(r.from, zone),
        to: startOfDay(r.to, zone),
        zone,
      };
    }
  }
}

// ---- evaluate -----------------------------------------------------------------------------------------

function cmpNum(cmp: Cmp, a: number, b: number): boolean {
  switch (cmp) {
    case '=':
      return a === b;
    case '>':
      return a > b;
    case '>=':
      return a >= b;
    case '<':
      return a < b;
    case '<=':
      return a <= b;
  }
}

function matchesTime(item: Item, s: Extract<FilterSpec, { op: 'time' }>): boolean {
  const t = item.temporal;
  if (t.shape === 'calendar_period') {
    if (s.kind === 'before') return comparePlainDates(t.startDate, s.fromDate) < 0;
    if (s.kind === 'after') return comparePlainDates(t.startDate, s.fromDate) >= 0;
    return (
      comparePlainDates(t.startDate, s.toDate) < 0 && comparePlainDates(t.endDate, s.fromDate) > 0
    );
  }
  const start = t.shape === 'moment' ? t.at : t.start;
  const end = t.shape === 'moment' ? t.at : t.end;
  if (s.kind === 'before') return compareInstants(start, s.from) < 0;
  if (s.kind === 'after') return compareInstants(start, s.from) >= 0;
  if (t.shape === 'moment')
    return compareInstants(start, s.from) >= 0 && compareInstants(start, s.to) < 0;
  return compareInstants(start, s.to) < 0 && compareInstants(end, s.from) > 0;
}

function matchesIs(item: Item, flag: IsFlag, now: Instant, zone: IanaZone): boolean {
  switch (flag) {
    case 'recurring':
      return item.recurrence !== undefined;
    case 'overdue':
      return temporalState(item, now, zone).overdue;
    case 'ongoing':
    case 'upcoming':
    case 'past':
      return temporalState(item, now, zone).state === flag;
    case 'pending':
      return item.status === 'planned' || item.status === 'in_progress';
    case 'completed':
    case 'cancelled':
      return item.status === flag;
    case 'allday':
      return item.temporal.shape === 'calendar_period';
    case 'managed':
      return item.managedBy !== null;
    case 'private': {
      const core = item.metadata.core?.data;
      return (
        typeof core === 'object' && core !== null && !Array.isArray(core) && core.private === true
      );
    }
  }
}

/** In-memory evaluation of a spec against one item (tests, AI tools, small virtual folders). */
export function evaluate(
  item: Item,
  spec: FilterSpec,
  ctx: Pick<QueryContext, 'attachments' | 'alerts'> = {},
): boolean {
  switch (spec.op) {
    case 'all':
      return true;
    case 'none':
      return false;
    case 'and':
      return spec.items.every((s) => evaluate(item, s, ctx));
    case 'or':
      return spec.items.some((s) => evaluate(item, s, ctx));
    case 'not':
      return !evaluate(item, spec.item, ctx);
    case 'text': {
      const term = spec.term.toLowerCase();
      return [item.title, item.description, item.location, ...item.tags].some(
        (f) => f?.toLowerCase().includes(term) === true,
      );
    }
    case 'type':
      return item.semanticType === spec.value;
    case 'shape':
      return item.temporal.shape === spec.value;
    case 'status':
      return item.status === spec.value;
    case 'availability':
      return item.availability === spec.value;
    case 'priority':
      return cmpNum(spec.cmp, item.priority, spec.value);
    case 'tag':
      return item.tags.some((t) => t.toLowerCase() === spec.value);
    case 'source':
      return spec.kind === undefined
        ? item.source.extensionId?.toLowerCase() === spec.extensionId
        : item.source.kind === spec.kind;
    case 'in':
      return item.directoryId !== null && spec.directoryIds.includes(item.directoryId);
    case 'is':
      return matchesIs(item, spec.flag, spec.now, spec.zone);
    case 'has':
      switch (spec.what) {
        case 'attachment':
          return ctx.attachments?.has(item.id) ?? false;
        case 'alerts':
          return ctx.alerts?.has(item.id) ?? false;
        case 'description':
          return item.description !== undefined && item.description !== '';
        case 'location':
          return item.location !== undefined;
        case 'url':
          return item.url !== undefined;
        case 'recurrence':
          return item.recurrence !== undefined;
      }
      return false;
    case 'time':
      return matchesTime(item, spec);
  }
}

// ---- suggest ------------------------------------------------------------------------------------------

export interface Suggestion {
  /** Shown in the list. */
  readonly label: string;
  /** Replaces the token being typed. */
  readonly insert: string;
  readonly detail?: string;
}

export interface Suggestions {
  /** The character range the chosen suggestion replaces. */
  readonly from: number;
  readonly to: number;
  readonly items: readonly Suggestion[];
}

const FIELD_HELP: Record<(typeof QUERY_FIELDS)[number], string> = {
  type: 'event, task, deadline…',
  shape: 'moment, interval, period',
  in: 'a directory path',
  source: 'personal, import, an extension…',
  is: 'recurring, overdue, ongoing…',
  status: 'planned, completed…',
  priority: 'low … critical (or >=high)',
  tag: 'a tag',
  has: 'attachment, alerts, url…',
  availability: 'busy, free…',
  before: 'a date',
  after: 'a date',
  on: 'a date',
  during: 'a date or A..B',
};

const quoteIfNeeded = (s: string): string =>
  /[\s()"]/.test(s) ? `"${s.replace(/[\\"]/g, '\\$&')}"` : s;

function valuesFor(field: (typeof QUERY_FIELDS)[number], ctx: QueryContext): string[] {
  switch (field) {
    case 'type':
      return [...SEMANTIC_TYPES];
    case 'shape':
      return [...SHAPE_NAMES];
    case 'status':
      return [...STATUSES];
    case 'availability':
      return [...AVAILABILITIES];
    case 'is':
      return [...IS_FLAGS];
    case 'has':
      return [...HAS_FLAGS];
    case 'priority':
      return [...PRIORITY_WORDS];
    case 'source':
      return [...SOURCE_KINDS, ...(ctx.extensionIds ?? [])];
    case 'tag':
      return [...(ctx.tags ?? [])];
    case 'in': {
      const out: string[] = [];
      for (const d of ctx.tree.values())
        if (d.deletedAt === undefined) out.push(pathOf(ctx.tree, d.id));
      return out.sort();
    }
    case 'before':
    case 'after':
    case 'on':
    case 'during':
      return [...DATE_WORDS, '+7d', '-7d'];
  }
}

/** Completions for the token under `cursor`. */
export function suggest(query: string, cursor: number, ctx: QueryContext): Suggestions {
  const at = Math.max(0, Math.min(cursor, query.length));
  let from = at;
  while (from > 0 && !/[\s()]/.test(query.charAt(from - 1))) from--;
  let to = at;
  while (to < query.length && !/[\s()]/.test(query.charAt(to))) to++;
  const token = query.slice(from, at);
  const stripped = token.startsWith('-') ? token.slice(1) : token;
  const lead = token.length - stripped.length;
  const start = from + lead;

  const m = /^([A-Za-z]+):(>=|<=|>|<|=)?(.*)$/.exec(stripped);
  const name = m?.[1] ?? '';
  if (m !== null && (QUERY_FIELDS as readonly string[]).includes(name.toLowerCase())) {
    const field = name.toLowerCase() as (typeof QUERY_FIELDS)[number];
    const cmp = m[2] ?? '';
    const typed = (m[3] ?? '').replace(/^"/, '').toLowerCase();
    const valueFrom = start + name.length + 1 + cmp.length;
    const items = valuesFor(field, ctx)
      .filter((v) => v.toLowerCase().includes(typed))
      .sort(
        (a, b) =>
          Number(b.toLowerCase().startsWith(typed)) - Number(a.toLowerCase().startsWith(typed)),
      )
      .slice(0, 20)
      .map((v) => ({ label: v, insert: quoteIfNeeded(v) }));
    return { from: valueFrom, to, items };
  }
  const typed = stripped.toLowerCase();
  const items: Suggestion[] = [];
  if (typed !== '') {
    for (const f of QUERY_FIELDS) {
      if (f.startsWith(typed))
        items.push({ label: `${f}:`, insert: `${f}:`, detail: FIELD_HELP[f] });
    }
    if ('or'.startsWith(typed) && stripped === stripped.toUpperCase() && from > 0) {
      items.push({ label: 'OR', insert: 'OR' });
    }
  } else if (token === '') {
    for (const f of QUERY_FIELDS)
      items.push({ label: `${f}:`, insert: `${f}:`, detail: FIELD_HELP[f] });
  }
  return { from: start, to, items };
}
