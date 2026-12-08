import type { TreeNode } from './model.js';

/** A small explorer used by stories and tests. */
export const SAMPLE_TREE: readonly TreeNode[] = [
  {
    kind: 'directory',
    id: 'work',
    name: 'Work',
    color: 'blue',
    count: 4,
    children: [
      {
        kind: 'directory',
        id: 'courses',
        name: 'Courses',
        color: 'teal',
        children: [
          { kind: 'item', id: 'algo', name: 'Algorithms lecture', type: 'event', date: '9 Dec' },
          {
            kind: 'item',
            id: 'hw3',
            name: 'Homework 3',
            type: 'deadline',
            date: '12 Dec',
            priority: 4,
            overdue: true,
          },
        ],
      },
      { kind: 'directory', id: 'meetings', name: 'Meetings', children: [] },
      {
        kind: 'item',
        id: 'standup',
        name: 'Standup',
        type: 'event',
        date: '8 Dec',
        tentative: true,
      },
      { kind: 'item', id: 'report', name: 'Quarterly report', type: 'task', completed: true },
    ],
  },
  {
    kind: 'directory',
    id: 'github',
    name: 'GitHub',
    managedBy: 'GitHub',
    isReadOnly: true,
    children: [
      {
        kind: 'item',
        id: 'pr',
        name: 'Review PR 42',
        type: 'task',
        managedBy: 'GitHub',
        isReadOnly: true,
      },
    ],
  },
  {
    kind: 'directory',
    id: 'health',
    name: 'Health',
    color: 'green',
    children: [
      {
        kind: 'item',
        id: 'dentist',
        name: 'Dentist',
        type: 'event',
        date: '15 Dec',
        cancelled: true,
      },
      { kind: 'item', id: 'run', name: 'Morning run', type: 'log', pendingSync: true },
      { kind: 'item', id: 'pills', name: 'Vitamins', type: 'reminder', failedSave: true },
    ],
  },
];

/** `dirs` directories of `perDir` items each, all expanded: dirs × (perDir + 1) rows. */
export function largeTree(
  dirs: number,
  perDir: number,
): { roots: TreeNode[]; expanded: Set<string> } {
  const roots: TreeNode[] = [];
  const expanded = new Set<string>();
  for (let d = 0; d < dirs; d += 1) {
    const id = `d${String(d)}`;
    expanded.add(id);
    roots.push({
      kind: 'directory',
      id,
      name: `Directory ${String(d + 1)}`,
      children: Array.from({ length: perDir }, (_, i) => ({
        kind: 'item' as const,
        id: `${id}-i${String(i)}`,
        name: `Item ${String(i + 1)} of directory ${String(d + 1)}`,
        type: 'event' as const,
        date: '8 Dec',
      })),
    });
  }
  return { roots, expanded };
}
