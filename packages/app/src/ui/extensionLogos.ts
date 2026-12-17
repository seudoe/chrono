/** The name and logo of each extension that made an event, for the mark drawn on its events. */
import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { api, unwrap } from './api.js';

export interface ExtensionLogo {
  readonly name: string;
  readonly logo: string | null;
}

export type ExtensionLogos = ReadonlyMap<string, ExtensionLogo>;

export function useExtensionLogos(ids: readonly (string | null | undefined)[]): ExtensionLogos {
  const key = [...new Set(ids.filter((id): id is string => typeof id === 'string'))]
    .sort()
    .join('\n');
  const unique = useMemo(() => (key === '' ? [] : key.split('\n')), [key]);
  const results = useQueries({
    queries: unique.map((id) => ({
      queryKey: ['extension-logo', id],
      queryFn: () => unwrap(api.extensions.icon({ id })),
      staleTime: 5 * 60_000,
    })),
  });
  const found = JSON.stringify(results.map((r) => r.data ?? null));
  return useMemo(() => {
    const data = JSON.parse(found) as ({ name: string | null; dataUrl: string | null } | null)[];
    return new Map(
      unique.map((id, i) => [id, { name: data[i]?.name ?? id, logo: data[i]?.dataUrl ?? null }]),
    );
  }, [found, unique]);
}

/** The cue fields of a tree row or calendar entry for something an extension made. */
export function madeBy(
  logos: ExtensionLogos,
  id: string | null | undefined,
): { managedBy?: string; logo?: string } {
  if (id === null || id === undefined) return {};
  const found = logos.get(id);
  return {
    managedBy: found?.name ?? id,
    ...(found?.logo === null || found?.logo === undefined ? {} : { logo: found.logo }),
  };
}
