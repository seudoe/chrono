/** The name of a main-view page, for the `< Calendar` bar and the button back to it. */
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from './api.js';
import { useExtensionUi } from './extensionUi.js';
import { t } from './i18n.js';
import type { MainPage } from './store.js';

export function usePageTitle(page: MainPage | null): string {
  const views = useExtensionUi().views;
  const list = useQuery({
    queryKey: ['extensions'],
    queryFn: () => unwrap(api.extensions.list({})),
    enabled: page?.startsWith('extension:') === true,
  });
  if (page === null || page === 'calendar') return t('nav.calendar');
  if (page === 'settings') return t('nav.settings');
  if (page === 'trash') return t('explorer.trash');
  if (page === 'install') return t('ext.title');
  if (page.startsWith('extension:')) {
    const id = page.slice('extension:'.length);
    return list.data?.find((e) => e.id === id)?.name ?? id;
  }
  const [, extensionId, viewId] = page.split(':');
  return views.find((v) => v.extensionId === extensionId && v.id === viewId)?.title ?? page;
}
