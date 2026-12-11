/** The review card: what was found, and yes or no for each (decision L4). */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, InlineMessage } from '@chrono/ui-kit';
import type {
  CaptureBridge,
  CardAction,
  CardCommand,
  CardRow,
  CardSection,
  CardView,
  FolderOption,
} from '../../shared/capture.js';
import { t } from '../i18n.js';

type Send = (command: CardCommand) => void;

const quiet = { fontSize: 12, opacity: 0.75, margin: 0 } as const;
const field = { padding: '4px 6px', borderRadius: 6, font: 'inherit', minInlineSize: 0 } as const;
const PRIORITIES = [0, 1, 2, 3, 4] as const;
const ACTION_LABEL = {
  retry: 'capture.retry',
  signIn: 'capture.signIn',
  keep: 'capture.keep',
  recapture: 'capture.recapture',
  instruct: 'capture.instruct',
} as const satisfies Record<CardAction, string>;

function Row({
  section,
  row,
  folders,
  send,
}: {
  readonly section: string;
  readonly row: CardRow;
  readonly folders: readonly FolderOption[];
  readonly send: Send;
}): ReactNode {
  const open = row.status === 'open';
  const path = row.createChosen
    ? (row.createPath ?? '')
    : (folders.find((f) => f.id === row.directoryId)?.path ?? t('capture.topLevel'));
  return (
    <li style={{ display: 'grid', gap: 4, paddingBlock: 8, borderBlockStart: '1px solid #8884' }}>
      <input
        aria-label={t('capture.title')}
        defaultValue={row.title}
        disabled={!open || row.invalid !== undefined}
        style={{ ...field, fontWeight: 600 }}
        onBlur={(e) => {
          if (e.target.value !== row.title) {
            send({ kind: 'title', section, row: row.id, value: e.target.value });
          }
        }}
      />
      <p style={quiet}>{[row.type, row.when].filter(Boolean).join(' · ')}</p>
      {row.notes.map((note) => (
        <p key={note} style={quiet}>
          {note}
        </p>
      ))}
      {row.invalid !== undefined && <InlineMessage tone="danger">{row.invalid}</InlineMessage>}
      {row.duplicate !== undefined && open && (
        <InlineMessage tone="warning">
          {t('capture.duplicate', { item: row.duplicate })}
        </InlineMessage>
      )}
      {row.error !== undefined && <InlineMessage tone="danger">{row.error}</InlineMessage>}
      {open && row.invalid === undefined && (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            aria-label={t('capture.folder')}
            style={{ ...field, flex: 1 }}
            value={row.createChosen ? '+create' : (row.directoryId ?? '')}
            onChange={(e) => {
              const value = e.target.value;
              send({ kind: 'folder', section, row: row.id, value: value === '' ? null : value });
            }}
          >
            <option value="">{t('capture.topLevel')}</option>
            {row.createPath !== undefined && (
              <option value="+create">{t('capture.create', { path: row.createPath })}</option>
            )}
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.path}
              </option>
            ))}
          </select>
          <select
            aria-label={t('capture.priority')}
            style={field}
            value={row.priority}
            onChange={(e) => {
              const value = Number(e.target.value) as (typeof PRIORITIES)[number];
              send({ kind: 'priority', section, row: row.id, value });
            }}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {t(`capture.priority${String(p) as '0'}`)}
              </option>
            ))}
          </select>
          <Button
            variant="primary"
            onPress={() => {
              send({ kind: 'add', section, row: row.id });
            }}
          >
            {t('capture.yes')}
          </Button>
          <Button
            variant="secondary"
            onPress={() => {
              send({ kind: 'skip', section, row: row.id });
            }}
          >
            {t('capture.no')}
          </Button>
        </div>
      )}
      {row.status === 'added' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ flex: 1 }}>{t('capture.added', { folder: path })}</span>
          <Button
            variant="secondary"
            onPress={() => {
              send({ kind: 'undo', section, row: row.id });
            }}
          >
            {t('capture.undo')}
          </Button>
        </div>
      )}
      {row.status === 'skipped' && <p style={quiet}>{t('capture.skipped')}</p>}
      {row.status === 'undone' && <p style={quiet}>{t('capture.undone')}</p>}
    </li>
  );
}

function Section({
  section,
  folders,
  send,
}: {
  readonly section: CardSection;
  readonly folders: readonly FolderOption[];
  readonly send: Send;
}): ReactNode {
  const [asking, setAsking] = useState(false);
  const [instruction, setInstruction] = useState('');
  const waiting = section.rows.filter((r) => r.status === 'open' && r.invalid === undefined);
  const again = (): void => {
    setAsking(false);
    send({ kind: 'action', section: section.id, action: 'instruct', instruction });
  };
  return (
    <section style={{ display: 'grid', gap: 8, paddingBlockEnd: 8 }}>
      {section.state === 'reading' && <p role="status">{t('capture.reading')}</p>}
      {section.state === 'nothing' && <strong>{t('capture.nothing')}</strong>}
      {section.message !== undefined && (
        <p role="status" style={{ margin: 0 }}>
          {section.message}
        </p>
      )}
      {section.rows.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {section.rows.map((row) => (
            <Row key={row.id} section={section.id} row={row} folders={folders} send={send} />
          ))}
        </ul>
      )}
      {asking && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            again();
          }}
        >
          <input
            aria-label={t('capture.instruction')}
            placeholder={t('capture.instruction')}
            value={instruction}
            maxLength={500}
            style={{ ...field, inlineSize: '100%', boxSizing: 'border-box' }}
            onChange={(e) => {
              setInstruction(e.target.value);
            }}
          />
        </form>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {waiting.length > 1 && (
          <>
            <Button
              variant="primary"
              onPress={() => {
                send({ kind: 'addAll', section: section.id });
              }}
            >
              {t('capture.addAll')}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                send({ kind: 'skipAll', section: section.id });
              }}
            >
              {t('capture.skipAll')}
            </Button>
          </>
        )}
        {section.actions.map((action) => (
          <Button
            key={action}
            variant="secondary"
            onPress={() => {
              if (action !== 'instruct') send({ kind: 'action', section: section.id, action });
              else if (asking) again();
              else setAsking(true);
            }}
          >
            {t(ACTION_LABEL[action])}
          </Button>
        ))}
        {section.state !== 'results' && (
          <Button
            variant="secondary"
            onPress={() => {
              send({ kind: 'dismiss', section: section.id });
            }}
          >
            {section.state === 'reading' ? t('capture.cancel') : t('capture.dismiss')}
          </Button>
        )}
      </div>
    </section>
  );
}

export function Card({
  bridge,
  initial,
}: {
  readonly bridge: CaptureBridge;
  readonly initial: CardView;
}): ReactNode {
  const [view, setView] = useState(initial);
  const [confirm, setConfirm] = useState<number>();
  const content = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bridge.onView(setView);
    bridge.onConfirm(setConfirm);
  }, [bridge]);

  // The window is only as tall as what it shows.
  useEffect(() => {
    const el = content.current;
    if (el === null) return undefined;
    const observer = new ResizeObserver(() => {
      void bridge.resize(el.offsetHeight + 2);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [bridge]);

  const send: Send = (command) => {
    void bridge.command(command).then((r) => {
      setConfirm(r.confirm);
    });
  };

  return (
    <main style={{ position: 'fixed', inset: 0, overflow: 'auto', border: '1px solid #8886' }}>
      <div ref={content} style={{ padding: 12, display: 'grid', gap: 8 }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>{t('capture.card')}</strong>
          <Button
            variant="secondary"
            onPress={() => {
              send({ kind: 'close' });
            }}
          >
            {t('capture.close')}
          </Button>
        </header>
        {confirm !== undefined && (
          <div role="alertdialog" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span style={{ flex: 1 }}>{t('capture.discardAsk', { count: String(confirm) })}</span>
            <Button
              variant="primary"
              onPress={() => {
                send({ kind: 'close', confirmed: true });
              }}
            >
              {t('capture.discard')}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setConfirm(undefined);
              }}
            >
              {t('capture.keepOpen')}
            </Button>
          </div>
        )}
        {view.sections.map((s) => (
          <Section key={s.id} section={s} folders={view.folders} send={send} />
        ))}
      </div>
    </main>
  );
}
