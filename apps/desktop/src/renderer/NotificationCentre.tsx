import { useEffect, useState, type ReactNode } from 'react';
import { Button, Dialog, EmptyState } from '@chrono/ui-kit';
import { api, unwrap } from './api.js';
import { t } from './i18n.js';
import { useUi } from './store.js';

interface Entry {
  readonly dedupeKey: string;
  readonly itemId: string | null;
  readonly title: string;
  readonly fireAt: string;
  readonly missed: boolean;
}

/** Last 7 days of delivered and missed alerts (prompt 04 §7.2). */
export function NotificationCentre(): ReactNode {
  const open = useUi((s) => s.centreOpen);
  const [entries, setEntries] = useState<readonly Entry[]>([]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void unwrap(api.alerts.history({ days: 7 })).then(
      (rows) => {
        if (live) setEntries(rows);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [open]);

  const close = (): void => {
    useUi.getState().set({ centreOpen: false });
  };
  const snooze = (id: string, minutes: number): void => {
    void api.alerts.snooze({ itemId: id, minutes });
  };

  return (
    <Dialog
      title={t('centre.title')}
      isOpen={open}
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      {entries.length === 0 ? (
        <EmptyState title={t('centre.empty')}>{t('centre.emptyHelp')}</EmptyState>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
          {entries.map((e) => (
            <li key={e.dedupeKey} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ flex: 1, minInlineSize: 0 }}>
                <strong>{e.title}</strong>
                <div style={{ fontSize: 12, opacity: 0.75 }}>
                  {new Date(e.fireAt).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                  {e.missed ? ` · ${t('centre.missed')}` : ''}
                </div>
              </div>
              {e.itemId !== null && (
                <>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      if (e.itemId !== null) snooze(e.itemId, 15);
                    }}
                  >
                    {t('centre.snooze')}
                  </Button>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      useUi.getState().set({ activity: 'calendar', centreOpen: false });
                      if (e.itemId !== null) useUi.getState().select(e.itemId);
                    }}
                  >
                    {t('centre.open')}
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
