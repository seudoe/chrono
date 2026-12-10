/** The right-hand panel: the selected item, or the assistant. */
import type { ReactNode } from 'react';
import { SegmentedControl, SidebarView } from '@chrono/ui-kit';
import { AssistantPane } from './AssistantPane.js';
import { Details } from './Details.js';
import { t } from './i18n.js';
import { useUi } from './store.js';
import type { Viewer } from './viewer.js';

export function SecondaryPane({ viewer }: { readonly viewer: Viewer }): ReactNode {
  const tab = useUi((s) => s.secondaryTab);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', blockSize: '100%', minBlockSize: 0 }}>
      <div style={{ padding: '6px 8px' }}>
        <SegmentedControl
          label={t('ai.tabs')}
          segments={[
            { id: 'details', label: t('ai.tabDetails') },
            { id: 'assistant', label: t('ai.tabAssistant') },
          ]}
          value={tab}
          onChange={(secondaryTab) => {
            useUi.getState().set({ secondaryTab });
          }}
        />
      </div>
      <div style={{ flex: 1, minBlockSize: 0, display: 'flex', flexDirection: 'column' }}>
        {tab === 'details' ? (
          <Details viewer={viewer} />
        ) : (
          <SidebarView title={t('ai.tabAssistant')}>
            <AssistantPane />
          </SidebarView>
        )}
      </div>
    </div>
  );
}
