/** Capture settings, what is waiting to be read, and the history (prompt 10 §9). */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button, InlineMessage, Select, TextField } from '@chrono/ui-kit';
import type { CaptureState } from '../shared/capture.js';
import { attempt } from './actions.js';
import { api, unwrap } from './api.js';
import { t } from './i18n.js';

const quiet = { margin: 0, fontSize: 12, opacity: 0.75 } as const;
const TOP = 'top-level';

export function CaptureSettings(): ReactNode {
  const [state, setState] = useState<CaptureState>();
  const [shortcut, setShortcut] = useState<string>();

  const load = useCallback((next: () => Promise<CaptureState>) => {
    void attempt(async () => {
      setState(await next());
    });
  }, []);
  useEffect(() => {
    load(() => unwrap(api.capture.state({})));
  }, [load]);

  if (state === undefined) return null;
  const { settings } = state;
  const save = (patch: Parameters<typeof api.capture.settings>[0]['patch']): void => {
    load(() => unwrap(api.capture.settings({ patch })));
  };
  const manage = (params: Parameters<typeof api.capture.manage>[0]): void => {
    load(() => unwrap(api.capture.manage(params)));
  };

  return (
    <section style={{ display: 'grid', gap: 10 }} aria-label={t('capture.settings')}>
      <h2 style={{ fontSize: 14, margin: 0 }}>{t('capture.settings')}</h2>
      <TextField
        label={t('capture.shortcut')}
        value={shortcut ?? settings.shortcut}
        onChange={setShortcut}
      />
      {state.shortcutTaken && (
        <InlineMessage tone="warning">{t('capture.shortcutTaken')}</InlineMessage>
      )}
      <div>
        <Button
          variant="secondary"
          isDisabled={shortcut === undefined || shortcut.trim() === ''}
          onPress={() => {
            if (shortcut !== undefined) save({ shortcut: shortcut.trim() });
          }}
        >
          {t('capture.shortcutApply')}
        </Button>
      </div>
      <Select
        label={t('capture.defaultFolder')}
        value={settings.defaultDirectoryId ?? TOP}
        options={[
          { id: TOP, label: t('capture.topLevel') },
          ...state.folders.map((f) => ({ id: f.id, label: f.path })),
        ]}
        onChange={(key) => {
          save({ defaultDirectoryId: key === TOP ? null : String(key) });
        }}
      />
      <Select
        label={t('capture.corner')}
        value={settings.cardCorner}
        options={[
          { id: 'bottom-right', label: t('capture.bottomRight') },
          { id: 'top-right', label: t('capture.topRight') },
        ]}
        onChange={(key) => {
          save({ cardCorner: key === 'top-right' ? 'top-right' : 'bottom-right' });
        }}
      />
      {state.queued.length > 0 && (
        <div style={{ display: 'grid', gap: 6 }}>
          <strong style={{ fontSize: 13 }}>{t('capture.pending')}</strong>
          {state.queued.map((q) => (
            <div key={q.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ flex: 1 }}>
                {t('capture.queuedLine', {
                  at: new Date(q.at).toLocaleString(),
                  source: q.source,
                })}
              </span>
              <Button
                variant="secondary"
                onPress={() => {
                  manage({ action: 'discard', id: q.id });
                }}
              >
                {t('capture.discard')}
              </Button>
            </div>
          ))}
          <div>
            <Button
              variant="secondary"
              onPress={() => {
                manage({ action: 'processQueue' });
              }}
            >
              {t('capture.process')}
            </Button>
          </div>
        </div>
      )}
      {state.history.length > 0 && (
        <details>
          <summary>{t('capture.history')}</summary>
          {state.history.slice(0, 50).map((h, i) => (
            <p key={i} style={quiet}>
              {t('capture.historyLine', {
                at: new Date(h.at).toLocaleString(),
                source: h.source,
                found: String(h.found),
                added: String(h.added),
                outcome: h.outcome,
              })}
            </p>
          ))}
          <Button
            variant="secondary"
            onPress={() => {
              manage({ action: 'clearHistory' });
            }}
          >
            {t('capture.clearHistory')}
          </Button>
        </details>
      )}
    </section>
  );
}
