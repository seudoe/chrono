/** The Extensions sidebar: what is installed, and the store. */
import type { ReactNode } from 'react';
import { create } from 'zustand';
import { t } from './i18n.js';
import { SidebarNav } from './SidebarNav.js';

export type ExtensionsTab = 'installed' | 'explore';

export const useExtensionsTab = create<{ tab: ExtensionsTab }>(() => ({ tab: 'installed' }));

export function ExtensionsNav(): ReactNode {
  const tab = useExtensionsTab((s) => s.tab);
  return (
    <SidebarNav<ExtensionsTab>
      title={t('ext.title')}
      entries={[
        { id: 'installed', label: t('ext.tabInstalled') },
        { id: 'explore', label: t('ext.tabExplore') },
      ]}
      current={tab}
      onSelect={(next) => {
        useExtensionsTab.setState({ tab: next });
      }}
    />
  );
}
