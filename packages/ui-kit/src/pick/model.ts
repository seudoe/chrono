import type { IconName } from '../icons/Icon.js';
import type { Ranked } from './fuzzy.js';

/** One choice in a QuickPick or the CommandPalette. */
export interface PickEntry {
  readonly id: string;
  readonly label: string;
  /** Short text after the label (a category, a path). */
  readonly description?: string | undefined;
  /** Second line (a date, a longer explanation). */
  readonly detail?: string | undefined;
  readonly icon?: IconName | undefined;
  /** Group heading; groups appear in the order their first entry does. */
  readonly group?: string | undefined;
  /** Shortcut hint, e.g. `Mod+Shift+P`. */
  readonly shortcut?: string | undefined;
  /** Extra words matched by the filter (aliases). */
  readonly keywords?: readonly string[] | undefined;
  readonly isDisabled?: boolean | undefined;
  /** Why it is disabled; shown as text (never only as a tooltip). */
  readonly disabledReason?: string | undefined;
}

/** A row of the virtualised list: a group heading or an option. */
export type PickRow =
  | {
      readonly kind: 'heading';
      readonly key: string;
      readonly group: number;
      readonly title: string;
    }
  | {
      readonly kind: 'option';
      readonly key: string;
      readonly group: number;
      readonly result: Ranked<PickEntry>;
      /** 1-based position among all options (`aria-posinset`). */
      readonly position: number;
    };

export interface PickRows {
  readonly rows: readonly PickRow[];
  /** Row index of each option, in option order. */
  readonly options: readonly number[];
  /** Group titles by group number (`undefined` for an ungrouped list). */
  readonly groups: readonly (string | undefined)[];
}

/**
 * Lay ranked results out as rows. Grouped: by `group`, groups in first-seen order and rank order
 * inside each; ungrouped: one untitled group in rank order.
 */
export function pickRows(results: readonly Ranked<PickEntry>[], grouped: boolean): PickRows {
  const buckets = new Map<string, Ranked<PickEntry>[]>();
  if (grouped) {
    for (const r of results) {
      const g = r.item.group ?? '';
      let list = buckets.get(g);
      if (!list) {
        list = [];
        buckets.set(g, list);
      }
      list.push(r);
    }
  } else {
    buckets.set('', [...results]);
  }
  const rows: PickRow[] = [];
  const options: number[] = [];
  const groups: (string | undefined)[] = [];
  for (const [title, list] of buckets) {
    const group = groups.length;
    groups.push(grouped && title !== '' ? title : undefined);
    if (grouped && title !== '') rows.push({ kind: 'heading', key: `h:${title}`, group, title });
    for (const result of list) {
      options.push(rows.length);
      rows.push({ kind: 'option', key: result.item.id, group, result, position: options.length });
    }
  }
  return { rows, options, groups };
}

/** The highlighted option's row: the remembered one if still listed, else the first enabled. */
export function activeRow(model: PickRows, activeId: string | null): number {
  if (activeId !== null) {
    for (const i of model.options) {
      const row = model.rows[i];
      if (row?.kind === 'option' && row.key === activeId && row.result.item.isDisabled !== true)
        return i;
    }
  }
  return moveActive(model, -1, 1);
}

/**
 * The enabled option `steps` options away from row `from` (negative: up), clamped to the
 * first/last enabled one; −1 when nothing is enabled. `from` −1 starts before the first.
 */
export function moveActive(model: PickRows, from: number, steps: number): number {
  const enabled = model.options.filter((i) => {
    const row = model.rows[i];
    return row?.kind === 'option' && row.result.item.isDisabled !== true;
  });
  if (enabled.length === 0) return -1;
  const at = enabled.indexOf(from);
  let next: number;
  if (at === -1) next = steps > 0 ? steps - 1 : enabled.length + steps;
  else next = at + steps;
  return enabled[Math.min(Math.max(next, 0), enabled.length - 1)] ?? -1;
}
