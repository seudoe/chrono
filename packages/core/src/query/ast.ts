/**
 * Search query language (prompt 02 §10): AST, lexer, parser and printer.
 *
 * ```
 * query   := orExpr
 * orExpr  := andExpr ('OR' andExpr)*
 * andExpr := unary+
 * unary   := '-'? atom
 * atom    := '(' orExpr ')' | field ':' value | quotedString | word
 * ```
 */
import { err, ok, type Result } from '../result/result.js';
import { AVAILABILITIES, SEMANTIC_TYPES, SOURCE_KINDS, STATUSES } from '../model/item.js';

export const QUERY_FIELDS = [
  'type',
  'shape',
  'in',
  'source',
  'is',
  'status',
  'priority',
  'tag',
  'has',
  'availability',
  'before',
  'after',
  'on',
  'during',
] as const;
export type QueryField = (typeof QUERY_FIELDS)[number];

export type Cmp = '=' | '>' | '>=' | '<' | '<=';

export type Ast =
  | { readonly type: 'and'; readonly items: readonly Ast[] }
  | { readonly type: 'or'; readonly items: readonly Ast[] }
  | { readonly type: 'not'; readonly item: Ast }
  /** A free word or quoted phrase: a full-text term. */
  | { readonly type: 'text'; readonly value: string }
  | {
      readonly type: 'field';
      readonly field: QueryField;
      readonly value: string;
      readonly cmp?: Cmp;
    };

/** A parse failure with the character range to underline. */
export interface QueryParseError {
  readonly code: 'QUERY_INVALID';
  readonly message: string;
  readonly start: number;
  readonly end: number;
}

export const SHAPE_NAMES = ['moment', 'interval', 'period'] as const;
export const PRIORITY_WORDS = ['none', 'low', 'normal', 'high', 'critical'] as const;
export const IS_FLAGS = [
  'recurring',
  'overdue',
  'ongoing',
  'upcoming',
  'past',
  'pending',
  'completed',
  'cancelled',
  'allday',
  'managed',
  'private',
] as const;
export const HAS_FLAGS = [
  'attachment',
  'alerts',
  'description',
  'location',
  'recurrence',
  'url',
] as const;
export const DATE_WORDS = [
  'today',
  'tomorrow',
  'yesterday',
  'this-week',
  'next-week',
  'last-week',
  'this-month',
  'next-month',
  'last-month',
] as const;

const ENUMS: Partial<Record<QueryField, readonly string[]>> = {
  type: SEMANTIC_TYPES,
  shape: SHAPE_NAMES,
  status: STATUSES,
  availability: AVAILABILITIES,
  is: IS_FLAGS,
  has: HAS_FLAGS,
};

/** Day offsets like `+7d`, `-30d`, `+2w`. */
export const OFFSET_RE = /^([+-])(\d{1,4})([dw])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

function validDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1) return false;
  const days = [
    31,
    y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  return d <= (days[m - 1] ?? 0);
}

function validMonth(s: string): boolean {
  if (!MONTH_RE.test(s)) return false;
  const m = Number(s.slice(5));
  return m >= 1 && m <= 12;
}

/** One date expression (no range). */
export function isDateExpr(s: string): boolean {
  return (
    validDate(s) ||
    (DATE_WORDS as readonly string[]).includes(s) ||
    OFFSET_RE.test(s) ||
    validMonth(s)
  );
}

/** The message for an invalid `field:value`, or `undefined` when it is fine. */
export function fieldProblem(field: QueryField, value: string, cmp?: Cmp): string | undefined {
  if (cmp !== undefined && field !== 'priority' && !(field === 'in' && cmp === '=')) {
    return `"${field}:" does not take a comparison.`;
  }
  const choices = ENUMS[field];
  if (choices !== undefined) {
    return choices.includes(value.toLowerCase())
      ? undefined
      : `"${value}" is not a ${field}. Try: ${choices.join(', ')}.`;
  }
  switch (field) {
    case 'priority': {
      const ok =
        (PRIORITY_WORDS as readonly string[]).includes(value.toLowerCase()) ||
        /^[0-4]$/.test(value);
      return ok ? undefined : `"${value}" is not a priority. Try: ${PRIORITY_WORDS.join(', ')}.`;
    }
    case 'source':
      return (SOURCE_KINDS as readonly string[]).includes(value.toLowerCase()) ||
        /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/i.test(value)
        ? undefined
        : `"${value}" is not a source. Use ${SOURCE_KINDS.join(', ')} or an extension id.`;
    case 'before':
    case 'after':
      return isDateExpr(value)
        ? undefined
        : `"${value}" is not a date. Use YYYY-MM-DD, today, +7d…`;
    case 'on':
    case 'during': {
      const parts = value.split('..');
      const good =
        parts.length === 1
          ? isDateExpr(value)
          : parts.length === 2 && field === 'during' && parts.every((p) => validDate(p));
      return good
        ? undefined
        : `"${value}" is not a date${field === 'during' ? ' or range (A..B)' : ''}.`;
    }
    case 'tag':
    case 'in':
      return value.length > 0 ? undefined : `"${field}:" needs a value.`;
    case 'type':
    case 'shape':
    case 'status':
    case 'availability':
    case 'is':
    case 'has':
      return undefined;
  }
}

// ---- Lexer -------------------------------------------------------------------------------------------

type Token =
  | { kind: 'lparen' | 'rparen' | 'minus'; start: number; end: number }
  | { kind: 'word' | 'quoted'; text: string; start: number; end: number }
  | { kind: 'field'; field: string; cmp?: Cmp; text: string; start: number; end: number };

const fail = (message: string, start: number, end: number): Result<never, QueryParseError> =>
  err({ code: 'QUERY_INVALID', message, start, end });

function readQuoted(q: string, open: number): { text: string; end: number } | undefined {
  let out = '';
  for (let i = open + 1; i < q.length; i++) {
    const ch = q.charAt(i);
    if (ch === '\\' && i + 1 < q.length) {
      out += q.charAt(i + 1);
      i++;
    } else if (ch === '"') return { text: out, end: i + 1 };
    else out += ch;
  }
  return undefined;
}

function lex(q: string): Result<Token[], QueryParseError> {
  const tokens: Token[] = [];
  let i = 0;
  while (i < q.length) {
    const ch = q.charAt(i);
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === '(' || ch === ')') {
      tokens.push({ kind: ch === '(' ? 'lparen' : 'rparen', start: i, end: i + 1 });
      i++;
    } else if (ch === '-' && i + 1 < q.length && !/\s/.test(q.charAt(i + 1))) {
      tokens.push({ kind: 'minus', start: i, end: i + 1 });
      i++;
    } else if (ch === '"') {
      const r = readQuoted(q, i);
      if (r === undefined) return fail('Missing closing quote.', i, q.length);
      tokens.push({ kind: 'quoted', text: r.text, start: i, end: r.end });
      i = r.end;
    } else {
      const m = /^([A-Za-z]+):/.exec(q.slice(i));
      if (m !== null) {
        const field = m[1] ?? '';
        let j = i + m[0].length;
        const cm = /^(>=|<=|>|<|=)/.exec(q.slice(j));
        const cmp = cm === null ? undefined : (cm[1] as Cmp);
        if (cm !== null) j += cm[0].length;
        let text: string;
        let end: number;
        if (q.charAt(j) === '"') {
          const r = readQuoted(q, j);
          if (r === undefined) return fail('Missing closing quote.', j, q.length);
          text = r.text;
          end = r.end;
        } else {
          end = j;
          while (end < q.length && !/[\s()]/.test(q.charAt(end))) end++;
          text = q.slice(j, end);
        }
        tokens.push({
          kind: 'field',
          field,
          ...(cmp === undefined ? {} : { cmp }),
          text,
          start: i,
          end,
        });
        i = end;
      } else {
        let end = i;
        while (end < q.length && !/[\s()]/.test(q.charAt(end))) end++;
        tokens.push({ kind: 'word', text: q.slice(i, end), start: i, end });
        i = end;
      }
    }
  }
  return ok(tokens);
}

// ---- Parser ------------------------------------------------------------------------------------------

class Parser {
  private pos = 0;
  constructor(
    private readonly tokens: readonly Token[],
    private readonly length: number,
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private isOr(t: Token | undefined): boolean {
    return t?.kind === 'word' && t.text === 'OR';
  }

  parseAll(): Result<Ast, QueryParseError> {
    if (this.tokens.length === 0) return ok({ type: 'and', items: [] });
    const r = this.parseOr();
    if (!r.ok) return r;
    const rest = this.peek();
    if (rest !== undefined) return fail('Unexpected ")".', rest.start, rest.end);
    return r;
  }

  private parseOr(): Result<Ast, QueryParseError> {
    const items: Ast[] = [];
    for (;;) {
      const a = this.parseAnd();
      if (!a.ok) return a;
      if (a.value.type === 'or') items.push(...a.value.items);
      else items.push(a.value);
      if (this.isOr(this.peek())) {
        this.pos++;
        continue;
      }
      break;
    }
    return ok(
      items.length === 1 ? (items[0] ?? { type: 'and', items: [] }) : { type: 'or', items },
    );
  }

  private parseAnd(): Result<Ast, QueryParseError> {
    const items: Ast[] = [];
    for (;;) {
      const t = this.peek();
      if (t === undefined || t.kind === 'rparen' || this.isOr(t)) break;
      const u = this.parseUnary();
      if (!u.ok) return u;
      if (u.value.type === 'and') items.push(...u.value.items);
      else items.push(u.value);
    }
    if (items.length === 0) {
      const t = this.peek();
      const at = t?.start ?? this.length;
      return fail(
        t === undefined
          ? 'Expected a search term.'
          : this.isOr(t)
            ? 'Expected a term before OR.'
            : 'Expected a search term.',
        at,
        t?.end ?? this.length,
      );
    }
    return ok(
      items.length === 1 ? (items[0] ?? { type: 'and', items: [] }) : { type: 'and', items },
    );
  }

  private parseUnary(): Result<Ast, QueryParseError> {
    const t = this.peek();
    if (t?.kind === 'minus') {
      this.pos++;
      const a = this.parseAtom();
      return a.ok ? ok({ type: 'not', item: a.value }) : a;
    }
    return this.parseAtom();
  }

  private parseAtom(): Result<Ast, QueryParseError> {
    const t = this.peek();
    if (t === undefined) return fail('Expected a search term.', this.length, this.length);
    this.pos++;
    switch (t.kind) {
      case 'lparen': {
        const inner = this.parseOr();
        if (!inner.ok) return inner;
        const close = this.peek();
        if (close?.kind !== 'rparen')
          return fail('Missing ")".', t.start, close?.end ?? this.length);
        this.pos++;
        return inner;
      }
      case 'rparen':
        return fail('Unexpected ")".', t.start, t.end);
      case 'minus':
        return fail('Unexpected "-".', t.start, t.end);
      case 'word':
      case 'quoted':
        return ok({ type: 'text', value: t.text });
      case 'field': {
        const field = t.field.toLowerCase();
        if (!(QUERY_FIELDS as readonly string[]).includes(field)) {
          return fail(
            `Unknown filter "${t.field}:". Put quotes around text that contains a colon.`,
            t.start,
            t.start + t.field.length + 1,
          );
        }
        const f = field as QueryField;
        if (t.text === '') return fail(`"${f}:" needs a value.`, t.start, t.end);
        const problem = fieldProblem(f, t.text, t.cmp);
        if (problem !== undefined) return fail(problem, t.start, t.end);
        return ok({
          type: 'field',
          field: f,
          value: t.text,
          ...(t.cmp === undefined ? {} : { cmp: t.cmp }),
        });
      }
    }
  }
}

/**
 * Parses a query. An empty query matches everything (`{ type: 'and', items: [] }`).
 * Errors carry the character range to underline.
 */
export function parse(query: string): Result<Ast, QueryParseError> {
  const tokens = lex(query);
  if (!tokens.ok) return tokens;
  return new Parser(tokens.value, query.length).parseAll();
}

// ---- Printer -----------------------------------------------------------------------------------------

const quote = (s: string): string => `"${s.replace(/[\\"]/g, '\\$&')}"`;

function textNeedsQuotes(s: string): boolean {
  return s === '' || s === 'OR' || /[\s()"]/.test(s) || s.startsWith('-') || /^[A-Za-z]+:/.test(s);
}

function valueNeedsQuotes(s: string): boolean {
  return s === '' || /[\s()"]/.test(s);
}

function printNode(n: Ast, wrapGroups: boolean): string {
  switch (n.type) {
    case 'text':
      return textNeedsQuotes(n.value) ? quote(n.value) : n.value;
    case 'field':
      return `${n.field}:${n.cmp ?? ''}${valueNeedsQuotes(n.value) ? quote(n.value) : n.value}`;
    case 'not': {
      const inner = printNode(n.item, true);
      const group = n.item.type === 'and' || n.item.type === 'or' || n.item.type === 'not';
      return group && !inner.startsWith('(') ? `-(${inner})` : `-${inner}`;
    }
    case 'and': {
      const s = n.items
        .map((i) => (i.type === 'or' ? `(${printNode(i, false)})` : printNode(i, true)))
        .join(' ');
      return wrapGroups && n.items.length > 1 ? `(${s})` : s;
    }
    case 'or': {
      const s = n.items.map((i) => printNode(i, false)).join(' OR ');
      return wrapGroups ? `(${s})` : s;
    }
  }
}

/** Turns an AST back into query text: `parse(print(ast))` equals `ast` for parser-shaped trees. */
export function print(ast: Ast): string {
  return printNode(ast, false);
}
