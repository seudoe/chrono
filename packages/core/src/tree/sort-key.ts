/**
 * Fractional indexing for manual ordering (prompt 02 §8). Keys are an integer part (a head letter
 * that encodes its length, then base-62 digits) plus an optional fractional part. Keys compare
 * correctly as plain strings, and `keyBetween` always has room for another key.
 *
 * Based on the published algorithm by David Greenspan (public domain).
 */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SMALLEST = `A${'0'.repeat(26)}`;

function intLength(head: string): number {
  if (head >= 'a' && head <= 'z') return head.charCodeAt(0) - 97 + 2;
  if (head >= 'A' && head <= 'Z') return 90 - head.charCodeAt(0) + 2;
  throw new Error(`invalid sort key head ${head}`);
}

function intPart(key: string): string {
  const n = intLength(key.charAt(0));
  if (n > key.length) throw new Error(`invalid sort key ${key}`);
  return key.slice(0, n);
}

/** True for a well-formed key that is not the reserved smallest value. */
export function isValidSortKey(key: string): boolean {
  if (key === SMALLEST || key.length < 2) return false;
  try {
    const i = intPart(key);
    const frac = key.slice(i.length);
    if (frac.endsWith('0')) return false;
    for (const ch of key) if (!DIGITS.includes(ch)) return false;
    return true;
  } catch {
    return false;
  }
}

function midpoint(a: string, b: string | null): string {
  if (b !== null && a >= b) throw new Error(`${a} >= ${b}`);
  if (a.endsWith('0') || (b?.endsWith('0') ?? false)) throw new Error('trailing zero');
  if (b !== null) {
    let n = 0;
    while ((a.charAt(n) || '0') === b.charAt(n)) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const da = a === '' ? 0 : DIGITS.indexOf(a.charAt(0));
  const db = b === null ? DIGITS.length : DIGITS.indexOf(b.charAt(0));
  if (db - da > 1) return DIGITS.charAt(Math.round(0.5 * (da + db)));
  if (b !== null && b.length > 1) return b.slice(0, 1);
  return DIGITS.charAt(da) + midpoint(a.slice(1), null);
}

function increment(x: string): string | null {
  const head = x.charAt(0);
  const digs = x.slice(1).split('');
  let carry = true;
  for (let i = digs.length - 1; carry && i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i] ?? '') + 1;
    if (d === DIGITS.length) digs[i] = '0';
    else {
      digs[i] = DIGITS.charAt(d);
      carry = false;
    }
  }
  if (!carry) return head + digs.join('');
  if (head === 'Z') return 'a0';
  if (head === 'z') return null;
  const h = String.fromCharCode(head.charCodeAt(0) + 1);
  if (h > 'a') digs.push('0');
  else digs.pop();
  return h + digs.join('');
}

function decrement(x: string): string | null {
  const head = x.charAt(0);
  const digs = x.slice(1).split('');
  let borrow = true;
  for (let i = digs.length - 1; borrow && i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i] ?? '') - 1;
    if (d === -1) digs[i] = DIGITS.charAt(DIGITS.length - 1);
    else {
      digs[i] = DIGITS.charAt(d);
      borrow = false;
    }
  }
  if (!borrow) return head + digs.join('');
  if (head === 'a') return `Z${DIGITS.charAt(DIGITS.length - 1)}`;
  if (head === 'A') return null;
  const h = String.fromCharCode(head.charCodeAt(0) - 1);
  if (h < 'Z') digs.push(DIGITS.charAt(DIGITS.length - 1));
  else digs.pop();
  return h + digs.join('');
}

/**
 * A key strictly between `a` and `b` (`null` = no bound). `keyBetween(null, null)` is the first
 * key. Throws only when `a >= b` or a key is malformed (programmer bug).
 *
 * @example keyBetween('a0', 'a1') // 'a0V'
 */
export function keyBetween(a: string | null, b: string | null): string {
  if (a !== null && !isValidSortKey(a)) throw new Error(`invalid sort key ${a}`);
  if (b !== null && !isValidSortKey(b)) throw new Error(`invalid sort key ${b}`);
  if (a !== null && b !== null && a >= b) throw new Error(`${a} >= ${b}`);
  if (a === null && b === null) return 'a0';
  if (a === null && b !== null) {
    const ib = intPart(b);
    const fb = b.slice(ib.length);
    if (ib === SMALLEST) return ib + midpoint('', fb);
    if (ib < b) return ib;
    const res = decrement(ib);
    if (res === null) throw new Error('cannot decrement any more');
    return res;
  }
  if (a !== null && b === null) {
    const ia = intPart(a);
    const fa = a.slice(ia.length);
    const i = increment(ia);
    return i ?? ia + midpoint(fa, null);
  }
  if (a === null || b === null) throw new Error('unreachable');
  const sa: string = a;
  const sb: string = b;
  const ia = intPart(sa);
  const fa = sa.slice(ia.length);
  const ib = intPart(sb);
  const fb = sb.slice(ib.length);
  if (ia === ib) return ia + midpoint(fa, fb);
  const i = increment(ia);
  if (i === null) throw new Error('cannot increment any more');
  if (i < sb) return i;
  return ia + midpoint(fa, null);
}

/** `n` increasing keys between `a` and `b`. */
export function keysBetween(a: string | null, b: string | null, n: number): string[] {
  const out: string[] = [];
  let prev = a;
  for (let i = 0; i < n; i++) {
    const k = keyBetween(prev, b);
    out.push(k);
    prev = k;
  }
  return out;
}
