import { useState, type ReactNode } from 'react';
import { AlertDialog, Button, EmptyState } from '@synqroy/ui-kit';
import { api, unwrap } from './api.js';
import { attempt, notify, restoreDirectory, restoreItems } from './actions.js';
import { t } from './i18n.js';
import { useTrash } from './queries.js';
import { useUi } from './store.js';

export function TrashView(): ReactNode {
  const trash = useTrash().data;
  const [confirm, setConfirm] = useState(false);
  const dirs = trash?.directories ?? [];
  const items = trash?.items ?? [];
  const empty = dirs.length === 0 && items.length === 0;

  return (
    <div
      style={{
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        blockSize: '100%',
        overflow: 'auto',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0, fontSize: 18 }}>{t('trash.title')}</h1>
        <Button
          variant="secondary"
          isDisabled={empty}
          onPress={() => {
            setConfirm(true);
          }}
        >
          {t('trash.empty')}
        </Button>
      </div>
      {empty && <EmptyState title={t('trash.nothing')}>{t('trash.nothingHelp')}</EmptyState>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
        {dirs.map((d) => (
          <li key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span>{t('trash.directory', { name: d.name })}</span>
            <Button
              variant="secondary"
              onPress={() => {
                void restoreDirectory(d.id);
              }}
            >
              {t('trash.restore')}
            </Button>
          </li>
        ))}
        {items.map((it) => (
          <li key={it.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <button
              type="button"
              style={{ all: 'unset', cursor: 'pointer' }}
              onClick={() => {
                useUi.getState().select(it.id);
              }}
            >
              {it.title}
            </button>
            <Button
              variant="secondary"
              onPress={() => {
                void restoreItems([it.id]);
              }}
            >
              {t('trash.restore')}
            </Button>
          </li>
        ))}
      </ul>
      <AlertDialog
        title={t('trash.confirmTitle')}
        isOpen={confirm}
        onOpenChange={setConfirm}
        confirmLabel={t('trash.confirmAction')}
        tone="danger"
        onConfirm={() => {
          setConfirm(false);
          void attempt(async () => {
            const r = await unwrap(api.trash.purge({ olderThanDays: 0 }));
            notify({ title: t('trash.purged', { count: r.purged }) });
          }, t('trash.purgeFailed'));
        }}
      >
        {t('trash.confirmBody')}
      </AlertDialog>
    </div>
  );
}
