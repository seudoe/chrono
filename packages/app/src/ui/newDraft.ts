/**
 * What the form for a new item starts with. Each click that asks for a new item is a request of
 * its own: it decides the date and directory, and text left unsent from before is kept.
 */
import type { EditorValue } from './ItemEditor.js';

/** Requests whose date and directory have been put in the form already. */
const applied = new WeakSet();
const numbers = new WeakMap<object, number>();
let count = 0;

/** Tells one request from the next, so the form starts again for each. */
export function requestKey(request: object): string {
  const n = numbers.get(request) ?? ++count;
  numbers.set(request, n);
  return `new:${String(n)}`;
}

export function markApplied(request: object): void {
  applied.add(request);
}

const written = (v: EditorValue): boolean =>
  [v.title, v.description, v.location, v.url, ...v.tags].some((s) => s.trim() !== '');

export function startingValue(
  request: { readonly draft: Readonly<Record<string, unknown>> },
  fresh: EditorValue,
  unsent: EditorValue | undefined,
): EditorValue {
  if (unsent === undefined) return fresh;
  // The same request again (the panel was closed and reopened): keep what was changed since.
  if (applied.has(request)) return unsent;
  if (!written(unsent)) return fresh;
  return {
    ...unsent,
    ...('temporal' in request.draft ? { temporal: fresh.temporal } : {}),
    ...('directoryId' in request.draft ? { directoryId: fresh.directoryId } : {}),
  };
}
