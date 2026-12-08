/**
 * Which recurring-edit scopes make sense for one occurrence (prompt 03 §6). PROPOSED: core has
 * no planRecurringEdit yet, so the UI derives the choice from counts it already holds.
 */
export type EditScope = 'this' | 'following' | 'all';

export interface ScopeFacts {
  /** The occurrence is the series' first (so "following" equals "all"). */
  readonly isFirst: boolean;
  /** Exceptions dated after this occurrence; a "following" split drops them. */
  readonly exceptionsAfter: number;
  /** All exceptions on the series; an "all" edit resets them. */
  readonly exceptionsTotal: number;
  /** Detached single occurrences cannot change the series. */
  readonly canEditSeries?: boolean | undefined;
}

export interface ScopePlan {
  readonly scopes: readonly EditScope[];
  /** Exceptions lost per scope; 0 means nothing to warn about. */
  readonly orphans: Readonly<Record<EditScope, number>>;
}

export function planScopes(facts: ScopeFacts): ScopePlan {
  const series = facts.canEditSeries ?? true;
  const scopes: EditScope[] = ['this'];
  if (series && !facts.isFirst) scopes.push('following');
  if (series) scopes.push('all');
  return {
    scopes,
    orphans: {
      this: 0,
      following: Math.max(0, facts.exceptionsAfter),
      all: Math.max(0, facts.exceptionsTotal),
    },
  };
}
