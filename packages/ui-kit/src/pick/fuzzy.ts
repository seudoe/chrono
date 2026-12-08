/** A half-open range `[start, end)` of matched characters in the original text. */
export type MatchRange = readonly [start: number, end: number];

export interface FuzzyMatch {
  /** Higher is better. Comparable only for the same query. */
  readonly score: number;
  readonly ranges: readonly MatchRange[];
}

/**
 * Lowercase and strip diacritics, one output char per input char (so indices map back). Chars
 * that decompose into several (e.g. "ß") keep only their first, which is enough for matching.
 */
export function foldText(text: string): string {
  // Fast path: ASCII needs only lowercasing (and keeps its length).
  // eslint-disable-next-line no-control-regex -- the ASCII range, on purpose
  if (/^[\u0000-\u007f]*$/u.test(text)) return text.toLowerCase();
  let out = '';
  for (const ch of text) {
    const base = ch.normalize('NFD')[0] ?? ch;
    out += base.toLowerCase().length === 1 ? base.toLowerCase() : base;
  }
  return out;
}

const SEPARATORS = new Set([' ', '-', '_', '/', '.', ':', '(', '[', '>', '#', '@']);

function isWordStart(text: string, i: number): boolean {
  if (i === 0) return true;
  const prev = text[i - 1] ?? ' ';
  const cur = text[i] ?? '';
  if (SEPARATORS.has(prev)) return true;
  // camelCase boundary in the original text.
  return prev === prev.toLowerCase() && cur !== cur.toLowerCase();
}

const BONUS_FIRST = 8;
const BONUS_WORD_START = 6;
const BONUS_CONSECUTIVE = 5;
const PENALTY_GAP = 1;
const NONE = Number.NEGATIVE_INFINITY;

/** Cheap rejection before the DP: most items in a long list don't contain the query at all. */
function isSubsequence(q: string, t: string): boolean {
  let at = 0;
  for (const ch of q) {
    at = t.indexOf(ch, at);
    if (at === -1) return false;
    at += 1;
  }
  return true;
}

// Scratch buffers reused across calls (matching is synchronous, so sharing is safe).
let bufN = 0;
let bufBack = 0;
let base = new Float64Array(0);
let rowA = new Float64Array(0);
let rowB = new Float64Array(0);
let backBuf = new Int32Array(0);
function scratch(
  n: number,
  q: number,
): { base: Float64Array; back: Int32Array; a: Float64Array; b: Float64Array } {
  if (n > bufN) {
    bufN = Math.max(n, bufN * 2, 64);
    base = new Float64Array(bufN);
    rowA = new Float64Array(bufN);
    rowB = new Float64Array(bufN);
  }
  if (n * q > bufBack) {
    bufBack = Math.max(n * q, bufBack * 2, 256);
    backBuf = new Int32Array(bufBack);
  }
  return { base, back: backBuf, a: rowA, b: rowB };
}

/**
 * Subsequence fuzzy match, scored like editors do: bonuses for matching the first character,
 * word starts (after separators or at camelCase humps) and consecutive runs, a small penalty per
 * gap. Dynamic programming over (query char, text position) with prefix maxima: O(q × t), and it
 * finds the best alignment ("crev" in "Create event" = **Cr**eate **ev**ent). `foldedText` may
 * be passed to skip refolding.
 */
export function fuzzyMatch(
  query: string,
  text: string,
  foldedText = foldText(text),
): FuzzyMatch | null {
  return matchPrepared(prepareQuery(query), text, foldedText);
}

/**
 * Fold a query for matching. Whitespace separates words for the typist; it is not matched (or
 * highlighted) itself, and word-start bonuses already reward "shw ftr" → "Show feature".
 */
function prepareQuery(query: string): string {
  return foldText(query).replace(/\s+/gu, '');
}

function matchPrepared(q: string, text: string, foldedText: string): FuzzyMatch | null {
  if (q === '') return { score: 0, ranges: [] };
  const n = foldedText.length;
  if (q.length > n || !isSubsequence(q, foldedText)) return null;

  const { base, back, a, b } = scratch(n, q.length);
  for (let i = 0; i < n; i += 1) {
    base[i] = 1 + (i === 0 ? BONUS_FIRST : 0) + (isWordStart(text, i) ? BONUS_WORD_START : 0);
  }
  // back[qi * n + ti] = text index of the previous query char's match.
  back.fill(-1, 0, q.length * n);
  let prev = a;
  let cur = b;
  prev.fill(NONE, 0, n);
  for (let i = 0; i < n; i += 1) if (foldedText[i] === q[0]) prev[i] = base[i] ?? 0;

  for (let qi = 1; qi < q.length; qi += 1) {
    cur.fill(NONE, 0, n);
    let bestBefore = NONE; // max of prev[0 .. i-2]
    let bestBeforeAt = -1;
    for (let i = 1; i < n; i += 1) {
      const p2 = prev[i - 2];
      if (i >= 2 && p2 !== undefined && p2 > bestBefore) {
        bestBefore = p2;
        bestBeforeAt = i - 2;
      }
      if (foldedText[i] !== q[qi]) continue;
      const consecutive = (prev[i - 1] ?? NONE) + BONUS_CONSECUTIVE;
      const gapped = bestBefore - PENALTY_GAP;
      const from = consecutive >= gapped ? i - 1 : bestBeforeAt;
      const score = Math.max(consecutive, gapped);
      if (score === NONE) continue;
      cur[i] = score + (base[i] ?? 0);
      back[qi * n + i] = from;
    }
    [prev, cur] = [cur, prev];
  }

  let end = -1;
  let best = NONE;
  for (let i = 0; i < n; i += 1) {
    const v = prev[i] ?? NONE;
    if (v > best) {
      best = v;
      end = i;
    }
  }
  if (end < 0) return null;

  const positions: number[] = [];
  for (let qi = q.length - 1, i = end; qi >= 0 && i >= 0; qi -= 1) {
    positions.push(i);
    i = back[qi * n + i] ?? -1;
  }
  positions.reverse();
  const ranges: [number, number][] = [];
  for (const p of positions) {
    const last = ranges[ranges.length - 1];
    if (last?.[1] === p) last[1] = p + 1;
    else ranges.push([p, p + 1]);
  }
  // Shorter texts win ties: "Open" beats "Open recent" for "open".
  return { score: best - n * 0.01, ranges };
}

export interface Rankable {
  readonly id: string;
  readonly label: string;
  /** Extra words matched with a small penalty (aliases, category). */
  readonly keywords?: readonly string[] | undefined;
}

export interface Ranked<T extends Rankable> {
  readonly item: T;
  readonly score: number;
  /** Ranges in `item.label` (empty when only a keyword matched). */
  readonly ranges: readonly MatchRange[];
}

interface Folded {
  readonly label: string;
  readonly keywords: readonly string[];
}

const foldCache = new WeakMap<Rankable, Folded>();
function folded(item: Rankable): Folded {
  let f = foldCache.get(item);
  if (f === undefined) {
    f = { label: foldText(item.label), keywords: (item.keywords ?? []).map(foldText) };
    foldCache.set(item, f);
  }
  return f;
}

/** Keyword matches rank below label matches of similar quality. */
const KEYWORD_PENALTY = 4;

function rankCandidates<T extends Rankable>(
  candidates: readonly { readonly item: T; readonly index: number }[],
  q: string,
  recency: ReadonlyMap<string, number>,
): (Ranked<T> & { readonly index: number })[] {
  const out: (Ranked<T> & { index: number })[] = [];
  for (const { item, index } of candidates) {
    const f = folded(item);
    let m = matchPrepared(q, item.label, f.label);
    let ranges = m?.ranges ?? [];
    if (!m) {
      item.keywords?.forEach((k, i) => {
        const km = matchPrepared(q, k, f.keywords[i] ?? k);
        if (km && (!m || km.score - KEYWORD_PENALTY > m.score)) {
          m = { score: km.score - KEYWORD_PENALTY, ranges: [] };
        }
      });
      ranges = [];
    }
    if (!m) continue;
    const r = recency.get(item.id);
    const boost = r === undefined ? 0 : Math.max(1, 6 - r);
    out.push({ item, score: m.score + boost, ranges, index });
  }
  return out.sort((a, b) => b.score - a.score || a.index - b.index);
}

function rankEmpty<T extends Rankable>(
  items: readonly T[],
  recency: ReadonlyMap<string, number>,
): Ranked<T>[] {
  const out = items.map((item) => ({ item, score: 0, ranges: [] as MatchRange[] }));
  const r = (x: Ranked<T>): number => recency.get(x.item.id) ?? Number.POSITIVE_INFINITY;
  return out.sort((a, b) => r(a) - r(b));
}

/**
 * Filter and rank. Empty query: recent items first (in recency order), then the rest in their
 * given order. Otherwise by score, with a boost for recent items; stable for ties. Keywords
 * match with a penalty and no highlighted ranges.
 */
export function rankItems<T extends Rankable>(
  items: readonly T[],
  query: string,
  recent: readonly string[] = [],
): Ranked<T>[] {
  const recency = new Map(recent.map((id, i) => [id, i]));
  const q = prepareQuery(query);
  if (q === '') return rankEmpty(items, recency);
  return rankCandidates(
    items.map((item, index) => ({ item, index })),
    q,
    recency,
  ).map(({ item, score, ranges }) => ({ item, score, ranges }));
}

/**
 * A `rankItems` with memory, for a field the user types into. When the query only grows, only
 * the previous matches can still match (subsequence matching is monotonic), so each keystroke
 * re-scores the shrinking candidate set rather than every item; results per query are kept, so
 * deleting characters is instant too. Memory resets when the items or recents change.
 */
export function createRanker<T extends Rankable>(): (
  items: readonly T[],
  query: string,
  recent?: readonly string[],
) => readonly Ranked<T>[] {
  const MAX_REMEMBERED = 64;
  let source: readonly T[] | undefined;
  let recentKey = '';
  let recency = new Map<string, number>();
  let all: readonly { readonly item: T; readonly index: number }[] = [];
  const byQuery = new Map<string, (Ranked<T> & { readonly index: number })[]>();
  let empty: readonly Ranked<T>[] | undefined;

  return (items, query, recent = []) => {
    const key = recent.join('\u0000');
    if (items !== source || key !== recentKey) {
      source = items;
      recentKey = key;
      recency = new Map(recent.map((id, i) => [id, i]));
      all = items.map((item, index) => ({ item, index }));
      byQuery.clear();
      empty = undefined;
    }
    const q = prepareQuery(query);
    if (q === '') return (empty ??= rankEmpty(items, recency));
    let ranked = byQuery.get(q);
    if (!ranked) {
      // The longest remembered prefix narrows the candidates.
      let candidates = all;
      for (let len = q.length - 1; len > 0; len -= 1) {
        const prior = byQuery.get(q.slice(0, len));
        if (prior) {
          candidates = [...prior].sort((a, b) => a.index - b.index);
          break;
        }
      }
      ranked = rankCandidates(candidates, q, recency);
      if (byQuery.size >= MAX_REMEMBERED) byQuery.clear();
      byQuery.set(q, ranked);
    }
    return ranked;
  };
}
