/**
 * An extension’s page in the main view (prompt 15 §7): managing it when it is installed, and
 * what the store says about it, with Install, either way.
 */
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from './api.js';
import { askConsent } from './installFlow.js';
import { KEY, Installed } from './ExtensionsView.js';
import { StoreDetail } from './ExploreView.js';

export function ExtensionPage({ id }: { readonly id: string }): ReactNode {
  const list = useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api.extensions.list({})),
    refetchInterval: 3000,
  });
  const store = useQuery({
    queryKey: [...KEY, 'store-status'],
    queryFn: () => unwrap(api.extensions.storeStatus({})),
    refetchInterval: 5000,
  });
  const installed = list.data ?? [];
  const here = installed.find((e) => e.id === id);
  return (
    <div style={{ padding: 16, display: 'grid', gap: 16, alignContent: 'start' }}>
      {here !== undefined && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          <Installed
            ext={here}
            waiting={store.data?.waiting.find((w) => w.id === id)?.version}
            revoked={store.data?.revoked.find((r) => r.id === id)?.reason}
            onPending={askConsent}
          />
        </ul>
      )}
      <StoreDetail
        id={id}
        installed={installed}
        onPending={askConsent}
        quiet={here !== undefined}
      />
    </div>
  );
}
