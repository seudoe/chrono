import { useEffect, useState, type ReactNode } from 'react';
import { Button, EmptyState, InlineMessage, TextField } from '@synqroy/ui-kit';
import { api, unwrap } from './api.js';
import { attempt, notify } from './actions.js';
import { t } from './i18n.js';
import { NameDialog } from './NameDialog.js';
import { goCalendar } from './layoutActions.js';
import { useUi } from './store.js';
import type { Viewer } from './viewer.js';

interface Hit {
  readonly item: { id: string; title: string; semanticType: string; status: string };
  readonly snippet?: string | undefined;
  readonly directoryPath: string | null;
}

/** `[match]` markers from the FTS snippet → highlighted spans (never raw HTML). */
function Snippet({ text }: { readonly text: string }): ReactNode {
  const parts = text.split(/(\[[^\]]*\])/);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('[') && p.endsWith(']') ? (
          <mark key={i}>{p.slice(1, -1)}</mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export function SearchView({ viewer }: { readonly viewer: Viewer }): ReactNode {
  const text = useUi((s) => s.searchText);
  const [hits, setHits] = useState<readonly Hit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    const handle = window.setTimeout(() => {
      void api.search.query({ text, limit: 100, zone: viewer.zone }).then((r) => {
        if (!live) return;
        setFailed(!r.ok);
        setHits(r.ok ? r.value : []);
      });
    }, 150);
    return () => {
      live = false;
      window.clearTimeout(handle);
    };
  }, [text, viewer.zone]);

  const open = (id: string): void => {
    useUi.getState().select(id);
    goCalendar();
  };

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
      <TextField
        label={t('search.label')}
        value={text}
        placeholder={t('search.placeholder')}
        onChange={(x) => {
          useUi.getState().set({ searchText: x });
        }}
      />
      {text.trim() !== '' && (
        <div>
          <Button
            variant="secondary"
            onPress={() => {
              setSaving(true);
            }}
          >
            {t('search.saveFolder')}
          </Button>
        </div>
      )}
      {failed && <InlineMessage tone="danger">{t('search.failed')}</InlineMessage>}
      {hits !== null && hits.length === 0 && !failed && (
        <EmptyState title={t('search.none')}>{t('search.noneHelp')}</EmptyState>
      )}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
        {(hits ?? []).map((h) => (
          <li key={h.item.id}>
            <button
              type="button"
              onClick={() => {
                open(h.item.id);
              }}
              style={{
                all: 'unset',
                cursor: 'pointer',
                display: 'grid',
                gap: 2,
                padding: '6px 8px',
                inlineSize: '100%',
                boxSizing: 'border-box',
              }}
            >
              <strong>{h.item.title}</strong>
              <span style={{ opacity: 0.75, fontSize: 12 }}>
                {[h.item.semanticType, h.item.status, h.directoryPath].filter(Boolean).join(' · ')}
              </span>
              {h.snippet !== undefined && (
                <span style={{ fontSize: 12 }}>
                  <Snippet text={h.snippet} />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <NameDialog
        title={t('search.saveFolder')}
        label={t('search.folderName')}
        isOpen={saving}
        onClose={() => {
          setSaving(false);
        }}
        onSubmit={(name) => {
          setSaving(false);
          void attempt(async () => {
            await unwrap(api.folders.save({ id: crypto.randomUUID(), name, query: text }));
            notify({ title: t('search.folderSaved', { name }), tone: 'success' });
          }, t('search.folderFailed'));
        }}
      />
    </div>
  );
}
