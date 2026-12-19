/** TanStack Query hooks over the generated API; change events invalidate by entity type. */
import { useEffect } from 'react';
import { QueryClient, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { IanaZone, Instant } from '@kalends/core';
import type { IpcResult } from '../ipc/index.js';
import { api, unwrap } from './api.js';

type Call = (...args: never[]) => Promise<IpcResult<unknown>>;
/** The query result for an API method: its success value. */
type Q<F extends Call> = UseQueryResult<Extract<Awaited<ReturnType<F>>, { ok: true }>['value']>;

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: false, refetchOnWindowFocus: false } },
});

export const keys = {
  profile: ['profile'] as const,
  directories: ['directories'] as const,
  rows: ['items', 'rows'] as const,
  window: (p: unknown) => ['items', 'window', p] as const,
  counters: (p: unknown) => ['items', 'counters', p] as const,
  item: (id: string) => ['items', 'item', id] as const,
  settings: ['settings'] as const,
  views: ['views'] as const,
  folders: ['folders'] as const,
  trash: ['trash'] as const,
  ops: ['ops'] as const,
  search: (p: unknown) => ['search', p] as const,
};

/**
 * Stores one setting and updates the cached settings straight away. Settings are not part of
 * change batches, so without this the form (and everything reading the viewer) kept the old value.
 */
export async function saveSetting(key: string, value: unknown): Promise<void> {
  await unwrap(api.settings.set({ key, value: value ?? null }));
  queryClient.setQueryData<Record<string, unknown>>(keys.settings, (old) => {
    const rest = Object.fromEntries(Object.entries(old ?? {}).filter(([k]) => k !== key));
    return value === undefined || value === null ? rest : { ...rest, [key]: value };
  });
}

/** Subscribe once at the root: every committed batch refreshes what it touched. No polling. */
export function useChangeEvents(): void {
  const qc = useQueryClient();
  useEffect(
    () =>
      api.onChange((batch) => {
        const types = new Set(batch.entities.map((e) => e.type));
        const touched = (t: string): boolean => types.has(t);
        if (touched('directory')) void qc.invalidateQueries({ queryKey: keys.directories });
        if (touched('item') || touched('directory') || touched('exception') || touched('alert')) {
          void qc.invalidateQueries({ queryKey: ['items'] });
          void qc.invalidateQueries({ queryKey: ['search'] });
          void qc.invalidateQueries({ queryKey: keys.trash });
        }
        void qc.invalidateQueries({ queryKey: keys.ops });
      }),
    [qc],
  );
}

export const useProfile = (): Q<typeof api.profile.get> =>
  useQuery({
    queryKey: keys.profile,
    queryFn: () => unwrap(api.profile.get({})),
    staleTime: Infinity,
  });

export const useDirectories = (): Q<typeof api.directories.list> =>
  useQuery({ queryKey: keys.directories, queryFn: () => unwrap(api.directories.list({})) });

export const useItemRows = (): Q<typeof api.items.rows> =>
  useQuery({ queryKey: keys.rows, queryFn: () => unwrap(api.items.rows({})) });

export interface WindowArgs {
  start: Instant;
  end: Instant;
  zone: IanaZone;
  directoryIds: string[] | null;
  weekStart: number;
  query?: string | undefined;
}

export function useWindow(args: WindowArgs | null): Q<typeof api.items.window> {
  return useQuery({
    queryKey: keys.window(args),
    enabled: args !== null,
    placeholderData: (prev) => prev,
    queryFn: () => {
      if (args === null) throw new Error('window query without arguments');
      return unwrap(
        api.items.window({
          start: args.start,
          end: args.end,
          viewerZone: args.zone,
          directoryIds: args.directoryIds,
          exactDirectories: true,
          weekStart: args.weekStart,
          ...(args.query === undefined ? {} : { query: args.query }),
        }),
      );
    },
  });
}

export const useCounters = (
  directoryIds: string[] | null,
  zone: string,
): Q<typeof api.items.counters> =>
  useQuery({
    queryKey: keys.counters({ directoryIds, zone }),
    queryFn: () => unwrap(api.items.counters({ directoryIds, zone, exactDirectories: true })),
    refetchInterval: 60_000,
  });

export const useItem = (id: string | null): Q<typeof api.items.get> =>
  useQuery({
    queryKey: keys.item(id ?? ''),
    enabled: id !== null,
    queryFn: () => unwrap(api.items.get({ id: id ?? '' })),
  });

export const useSettings = (): Q<typeof api.settings.getAll> =>
  useQuery({
    queryKey: keys.settings,
    queryFn: () => unwrap(api.settings.getAll({})),
    staleTime: Infinity,
  });

export const useSavedViews = (): Q<typeof api.views.list> =>
  useQuery({ queryKey: keys.views, queryFn: () => unwrap(api.views.list({})) });
export const useVirtualFolders = (): Q<typeof api.folders.list> =>
  useQuery({ queryKey: keys.folders, queryFn: () => unwrap(api.folders.list({})) });
export const useTrash = (): Q<typeof api.trash.list> =>
  useQuery({ queryKey: keys.trash, queryFn: () => unwrap(api.trash.list({})) });
export const useOpsStatus = (): Q<typeof api.ops.status> =>
  useQuery({ queryKey: keys.ops, queryFn: () => unwrap(api.ops.status({})) });
