/** What someone sees when they try to change an event an extension keeps in sync. */
import { useState, type ReactNode } from 'react';
import { Button, Dialog } from '@synqroy/ui-kit';
import type { ItemProvider } from '../ipc/contract.js';
import { api, unwrap } from './api.js';
import { attempt, notify, undo } from './actions.js';
import { t } from './i18n.js';
import { revealView } from './layoutActions.js';
import { useItem } from './queries.js';
import { useUi } from './store.js';

/** Copies a locked event into a personal one and opens it in the editor. */
export async function copyToEdit(id: string): Promise<void> {
  const r = await attempt(() => unwrap(api.items.copy({ ids: [id] })), t('locked.copyFailed'));
  const copy = r?.ids[0];
  if (copy === undefined) return;
  const s = useUi.getState();
  s.select(copy);
  s.set({ editing: true, creating: null });
  revealView('details');
  notify({
    title: t('locked.copied'),
    action: { label: t('status.undo'), onAction: () => void undo() },
  });
}

export function LockedDialog(): ReactNode {
  const id = useUi((s) => s.lockedItem);
  const detail = useItem(id).data;
  const close = (): void => {
    useUi.getState().set({ lockedItem: null });
  };
  if (id === null) return null;
  const name = detail?.provider?.name;
  return (
    <Dialog
      title={name === undefined ? t('locked.titleUnknown') : t('locked.title', { name })}
      isOpen
      onOpenChange={(o) => {
        if (!o) close();
      }}
      actions={
        <>
          <Button variant="secondary" onPress={close}>
            {t('editor.cancel')}
          </Button>
          <Button
            variant="primary"
            onPress={() => {
              close();
              void copyToEdit(id);
            }}
          >
            {t('locked.copy')}
          </Button>
        </>
      }
    >
      <p style={{ margin: 0 }}>{t('locked.body')}</p>
    </Dialog>
  );
}

const DAY_MS = 86_400_000;

/** "Provided by X", with the Official badge and how fresh its events are. */
export function ProviderLine({ provider }: { readonly provider: ItemProvider }): ReactNode {
  const [now] = useState(() => Date.now());
  const days =
    provider.updatedAt === null
      ? null
      : Math.max(0, Math.floor((now - Date.parse(provider.updatedAt)) / DAY_MS));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, opacity: 0.85 }}>
      <p style={{ margin: 0, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <span>
          {provider.official
            ? t('provider.by', { name: provider.name })
            : t('provider.from', { name: provider.name, publisher: provider.publisher })}
        </span>
        {provider.official && (
          <span
            style={{
              padding: '1px 6px',
              borderRadius: 999,
              border: '1px solid currentColor',
              fontSize: 11,
            }}
          >
            {t('provider.official')}
          </span>
        )}
      </p>
      {days !== null && (
        <p style={{ margin: 0, fontSize: 12 }}>{t('provider.updated', { days })}</p>
      )}
    </div>
  );
}
