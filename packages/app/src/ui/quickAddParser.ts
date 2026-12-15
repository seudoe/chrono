/** Quick add (prompt 04 §6.4): one line → structured fields, parsed locally. Pure and testable. */
import * as kalends from 'chrono-node';
import {
  addDays,
  instantFromEpochMs,
  instantToEpochMs,
  localToInstant,
  type Directory,
  type IanaZone,
  type ItemTemporal,
  type PlainDate,
  type SemanticType,
} from '@kalends/core';

export interface QuickAddResult {
  readonly title: string;
  readonly semanticType: SemanticType;
  readonly priority: 0 | 1 | 2 | 3 | 4 | undefined;
  readonly tags: string[];
  readonly temporal: ItemTemporal | undefined;
  readonly directoryId: string | null;
  /** The text matched as a date, for the preview. */
  readonly dateText: string | undefined;
  /** Things the user must resolve: never guessed silently. */
  readonly ambiguities: {
    readonly kind: 'directory';
    readonly input: string;
    readonly options: Directory[];
  }[];
  /** `in:` text that matched nothing. */
  readonly unknownDirectory: string | undefined;
}

const PREFIXES: Record<string, SemanticType> = {
  'event:': 'event',
  'deadline:': 'deadline',
  'task:': 'task',
  'reminder:': 'reminder',
  'log:': 'log',
  'tracker:': 'tracker',
};

/** Core priorities: 0 none, 1 low, 2 normal, 3 high, 4 critical. */
const PRIORITY_WORDS: Record<string, 0 | 1 | 2 | 3 | 4> = {
  none: 0,
  low: 1,
  normal: 2,
  medium: 2,
  med: 2,
  high: 3,
  urgent: 4,
  critical: 4,
};

/** Directories whose path (case-insensitive) ends with the typed `Parent/Child` path. */
export function matchDirectory(input: string, dirs: readonly Directory[]): Directory[] {
  const byId = new Map(dirs.map((d) => [d.id as string, d]));
  const pathOf = (d: Directory): string[] => {
    const out: string[] = [];
    let cur: Directory | undefined = d;
    let guard = 0;
    while (cur !== undefined && guard++ < 64) {
      out.unshift(cur.name.toLowerCase());
      cur = cur.parentId === null ? undefined : byId.get(cur.parentId);
    }
    return out;
  };
  const want = input
    .toLowerCase()
    .split('/')
    .map((x) => x.trim())
    .filter((x) => x !== '');
  if (want.length === 0) return [];
  const hits = dirs.filter((d) => {
    const p = pathOf(d);
    return want.every((seg, i) => p[p.length - want.length + i] === seg);
  });
  // An exact full-path match beats suffix matches.
  const exact = hits.filter((d) => pathOf(d).join('/') === want.join('/'));
  return exact.length === 1 ? exact : hits;
}

export function parseQuickAdd(
  text: string,
  ctx: { zone: IanaZone; now: number; directories: readonly Directory[] },
): QuickAddResult {
  let rest = text.trim();
  let semanticType: SemanticType = 'event';
  const lower = rest.toLowerCase();
  for (const [prefix, type] of Object.entries(PREFIXES)) {
    if (lower.startsWith(prefix)) {
      semanticType = type;
      rest = rest.slice(prefix.length).trim();
      break;
    }
  }
  const tags: string[] = [];
  rest = rest.replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (_m, pre: string, tag: string) => {
    if (!tags.some((x) => x.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    return pre;
  });
  let priority: QuickAddResult['priority'];
  rest = rest.replace(/(^|\s)(!{1,3}|![a-z]+|!\d)(?=\s|$)/gi, (_m, pre: string, tok: string) => {
    const word = tok.slice(1).toLowerCase();
    if (/^!+$/.test(tok)) priority = tok.length === 1 ? 3 : 4;
    else if (/^\d$/.test(word)) priority = Math.min(4, Number(word)) as 0 | 1 | 2 | 3 | 4;
    else priority = PRIORITY_WORDS[word];
    return pre;
  });

  let directoryId: string | null = null;
  let unknownDirectory: string | undefined;
  const ambiguities: QuickAddResult['ambiguities'] = [];
  rest = rest.replace(/(^|\s)in:(\S+)/i, (_m, pre: string, path: string) => {
    const hits = matchDirectory(path, ctx.directories);
    if (hits.length === 1 && hits[0] !== undefined) directoryId = hits[0].id;
    else if (hits.length > 1) ambiguities.push({ kind: 'directory', input: path, options: hits });
    else unknownDirectory = path;
    return pre;
  });

  // Dates: parsed against the viewer's "now". chrono-node reads wall-clock components, which are
  // then placed in the viewer's zone (not the machine's) so the result matches what is displayed.
  const ref = new Date(ctx.now);
  const found = kalends.parse(rest, ref, { forwardDate: true })[0];
  let temporal: ItemTemporal | undefined;
  let dateText: string | undefined;
  if (found !== undefined) {
    dateText = found.text;
    rest = (rest.slice(0, found.index) + ' ' + rest.slice(found.index + found.text.length)).trim();
    const s = found.start;
    const date =
      `${String(s.get('year')).padStart(4, '0')}-${String(s.get('month')).padStart(2, '0')}-${String(s.get('day')).padStart(2, '0')}` as PlainDate;
    const hasTime = s.isCertain('hour');
    const at = (
      d: PlainDate,
      h: number,
      m: number,
    ): ReturnType<typeof instantFromEpochMs> | undefined => {
      const r = localToInstant(
        `${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
        ctx.zone,
      );
      return r.ok ? r.value.instant : undefined;
    };
    if (!hasTime) {
      const e = found.end ?? null;
      const endDate =
        e === null
          ? addDays(date, 1)
          : addDays(
              `${String(e.get('year')).padStart(4, '0')}-${String(e.get('month')).padStart(2, '0')}-${String(e.get('day')).padStart(2, '0')}` as PlainDate,
              1,
            );
      temporal = {
        shape: 'calendar_period',
        startDate: date,
        endDate: endDate > date ? endDate : addDays(date, 1),
        granularity: 'day',
      };
    } else {
      const start = at(date, s.get('hour') ?? 0, s.get('minute') ?? 0);
      const e = found.end ?? null;
      if (start !== undefined) {
        if (semanticType === 'deadline' || semanticType === 'reminder' || semanticType === 'log') {
          temporal = { shape: 'moment', at: start, zone: ctx.zone };
        } else {
          let end = start;
          if (e?.isCertain('hour') === true) {
            const ed =
              `${String(e.get('year')).padStart(4, '0')}-${String(e.get('month')).padStart(2, '0')}-${String(e.get('day')).padStart(2, '0')}` as PlainDate;
            end = at(ed, e.get('hour') ?? 0, e.get('minute') ?? 0) ?? start;
          }
          if (instantToEpochMs(end) <= instantToEpochMs(start)) {
            end = instantFromEpochMs(instantToEpochMs(start) + 3_600_000);
          }
          temporal = { shape: 'interval', start, startZone: ctx.zone, end, endZone: ctx.zone };
        }
      }
    }
  }
  return {
    title: rest.replace(/\s+/g, ' ').trim(),
    semanticType,
    priority,
    tags,
    temporal,
    directoryId,
    dateText,
    ambiguities,
    unknownDirectory,
  };
}
