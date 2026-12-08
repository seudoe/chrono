export interface Measured {
  readonly id: string;
  readonly width: number;
  /** Higher stays visible longer. */
  readonly priority: number;
}

/**
 * Ids that fit in `available` px, keeping higher priorities first (ties: earlier items). When
 * anything overflows, `overflowWidth` is reserved for the "More" button.
 */
export function fitByPriority(
  items: readonly Measured[],
  available: number,
  overflowWidth: number,
): Set<string> {
  const total = items.reduce((sum, i) => sum + i.width, 0);
  if (total <= available) return new Set(items.map((i) => i.id));
  const ranked = items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.priority - a.item.priority || a.index - b.index);
  const visible = new Set<string>();
  let used = overflowWidth;
  for (const { item } of ranked) {
    if (used + item.width > available) continue;
    used += item.width;
    visible.add(item.id);
  }
  return visible;
}
