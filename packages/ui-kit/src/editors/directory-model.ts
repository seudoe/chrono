import type { Directory, DirectoryId } from '@kalends/core';

export interface DirectoryOption {
  readonly id: DirectoryId;
  readonly path: string;
  readonly isMount: boolean;
}

/** Full "A / B / C" path per visible folder; a deleted or hidden ancestor hides the subtree. */
export function directoryOptions(
  directories: readonly Directory[],
  query = '',
): readonly DirectoryOption[] {
  const byId = new Map(directories.map((d) => [d.id, d] as const));
  const needle = query.trim().toLowerCase();
  const out: DirectoryOption[] = [];
  for (const dir of directories) {
    const names: string[] = [];
    let cur: Directory | undefined = dir;
    let visible = true;
    const seen = new Set<DirectoryId>();
    while (cur !== undefined) {
      if (cur.deletedAt !== undefined || cur.hidden || seen.has(cur.id)) {
        visible = false;
        break;
      }
      seen.add(cur.id);
      names.unshift(cur.name);
      cur = cur.parentId === null ? undefined : byId.get(cur.parentId);
    }
    if (!visible) continue;
    const path = names.join(' / ');
    if (needle !== '' && !path.toLowerCase().includes(needle)) continue;
    out.push({ id: dir.id, path, isMount: dir.kind === 'mount' });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** A folder name is valid when non-empty after trimming and free of "/". */
export function isValidDirectoryName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed !== '' && !trimmed.includes('/');
}
