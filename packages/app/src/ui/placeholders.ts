/**
 * FAKE NUMBERS, asked for while the store is in development: replace with the listing's real
 * `installs`, `rating` and `reviews` before anyone outside testing sees them.
 */
export const shownRating = { stars: 0, count: 0 } as const;

/** A made-up download count that stays the same for one extension. */
export function shownDownloads(id: string): number {
  let hash = 7;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) % 100_003;
  return 500 + hash;
}
