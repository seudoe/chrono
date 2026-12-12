/** The assistant tab: conversations, suggestions to confirm, and things worth a look (09 §8). */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, IconButton, InlineMessage, Select, TextArea } from '@chrono/ui-kit';
import type {
  AssistantEvent,
  AssistantState,
  Insight,
  Proposal,
  ThreadEntry,
  ThreadView,
} from '../ipc/assistant.js';
import { attempt, reportError } from './actions.js';
import { api, unwrap } from './api.js';
import { useAssistant } from './assistantStore.js';
import { t, type AppMessageKey } from './i18n.js';
import { useItem } from './queries.js';
import { useUi } from './store.js';
import { openPage } from './layoutActions.js';

const row = { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } as const;
const quiet = { margin: 0, fontSize: 12, opacity: 0.75 } as const;
const card = {
  border: '1px solid color-mix(in srgb, currentColor 22%, transparent)',
  borderRadius: 6,
  padding: 8,
  display: 'grid',
  gap: 6,
} as const;
const text = { margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } as const;

const QUICK: readonly AppMessageKey[] = [
  'ai.quickToday',
  'ai.quickAttention',
  'ai.quickWeek',
  'ai.quickFree',
];

const NOTES = { stopped: 'ai.stopped', limit: 'ai.limit', cut_off: 'ai.cutOff' } as const;

function activity(tool: string): string {
  if (tool.startsWith('search') || tool === 'get_item') return t('ai.actSearch');
  if (tool.startsWith('list') || tool.startsWith('get_')) return t('ai.actRead');
  if (tool.includes('free') || tool.includes('conflict')) return t('ai.actFree');
  if (tool.startsWith('aggregate')) return t('ai.actCount');
  return t('ai.actPrepare');
}

function Card({
  threadId,
  proposal,
}: {
  readonly threadId: string;
  readonly proposal: Proposal;
}): ReactNode {
  const [confirming, setConfirming] = useState(false);
  const decide = (action: 'apply' | 'discard' | 'undo', confirmed?: boolean): void => {
    void attempt(() =>
      unwrap(
        api.assistant.decide({
          threadId,
          proposalId: proposal.id,
          action,
          ...(confirmed === undefined ? {} : { confirmed }),
        }),
      ),
    );
  };
  const { rows } = proposal.preview;
  return (
    <section style={card} aria-label={proposal.title}>
      <strong>{proposal.title}</strong>
      {proposal.rationale !== undefined && <p style={quiet}>{proposal.rationale}</p>}
      <ul style={{ margin: 0, paddingInlineStart: 16, display: 'grid', gap: 4 }}>
        {rows.slice(0, 30).map((r, i) => (
          <li key={i}>
            <span>
              {r.title} <span style={quiet}>{r.detail}</span>
            </span>
            {r.changes.map((c) => (
              <div key={c.field} style={quiet}>
                {t('ai.field', { field: c.field })} <del>{c.before}</del>{' '}
                {t('ai.becomes', { value: c.after })}
              </div>
            ))}
            {r.conflicts.length > 0 && (
              <div style={quiet}>{t('ai.overlaps', { titles: r.conflicts.join(', ') })}</div>
            )}
          </li>
        ))}
      </ul>
      {rows.length > 30 && <p style={quiet}>{t('ai.more', { count: rows.length - 30 })}</p>}
      {proposal.error !== undefined && (
        <InlineMessage tone="danger">{proposal.error}</InlineMessage>
      )}
      {confirming && proposal.warning !== undefined && (
        <InlineMessage tone="warning">{proposal.warning}</InlineMessage>
      )}
      <div style={row}>
        {proposal.status === 'pending' ? (
          <>
            <Button
              variant="primary"
              onPress={() => {
                if (proposal.warning !== undefined && !confirming) setConfirming(true);
                else decide('apply', confirming);
              }}
            >
              {confirming ? t('ai.applyAnyway') : t('ai.apply')}
            </Button>
            <Button
              onPress={() => {
                decide('discard');
              }}
            >
              {t('ai.discard')}
            </Button>
          </>
        ) : (
          <>
            <span role="status" style={quiet}>
              {t(`ai.status_${proposal.status}`)}
            </span>
            {proposal.status === 'applied' && (
              <Button
                onPress={() => {
                  decide('undo');
                }}
              >
                {t('ai.undo')}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Entry({
  threadId,
  entry,
}: {
  readonly threadId: string;
  readonly entry: ThreadEntry;
}): ReactNode {
  switch (entry.type) {
    case 'user':
      return (
        <div style={{ ...card, justifySelf: 'end', maxInlineSize: '90%' }}>
          {entry.context !== undefined && (
            <p style={quiet}>{t('ai.about', { title: entry.context })}</p>
          )}
          <p style={text}>{entry.text}</p>
        </div>
      );
    case 'assistant':
      return (
        <div style={{ display: 'grid', gap: 4 }}>
          <p style={text}>{entry.text}</p>
          {entry.note !== undefined && <p style={quiet}>{t(NOTES[entry.note])}</p>}
          {entry.refs !== undefined && (
            <div style={row}>
              {entry.refs.map((r) => (
                <Button
                  key={r.id}
                  variant="secondary"
                  onPress={() => {
                    useUi.getState().select(r.id);
                  }}
                >
                  {r.title}
                </Button>
              ))}
            </div>
          )}
        </div>
      );
    case 'activity':
      return <p style={quiet}>{activity(entry.tool)}</p>;
    case 'proposal':
      return <Card threadId={threadId} proposal={entry.proposal} />;
    case 'error':
      return <InlineMessage tone="danger">{entry.message}</InlineMessage>;
  }
}

/** Things worth a look, found on this device without the model. */
function Insights({
  insights,
  reload,
}: {
  readonly insights: readonly Insight[];
  readonly reload: (dismiss?: { id: string; stamp: string }) => void;
}): ReactNode {
  if (insights.length === 0) return null;
  const run = (insight: Insight): void => {
    const action = insight.action;
    if (action === undefined) return;
    void attempt(async () => {
      if (action.kind === 'open_day') {
        useUi.getState().set({ page: 'calendar', view: 'day', date: action.date });
      } else if (action.kind === 'complete') {
        const changes = { status: 'completed' };
        await unwrap<unknown>(
          action.recurrenceId === undefined
            ? api.items.update({ id: action.itemId, changes })
            : api.items.editOccurrence({
                seriesId: action.itemId,
                recurrenceId: action.recurrenceId,
                changes,
              }),
        );
      } else {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const temporal = {
          shape: 'interval',
          start: action.start,
          startZone: zone,
          end: action.end,
          endZone: zone,
        };
        const made = await unwrap(
          api.items.create({ draft: { title: action.title, semanticType: 'event', temporal } }),
        );
        useUi.getState().select(made.id);
      }
      reload();
    });
  };
  return (
    <section style={{ display: 'grid', gap: 6 }} aria-label={t('ai.insights')}>
      <strong>{t('ai.insights')}</strong>
      {insights.map((i) => (
        <div key={i.id} style={card}>
          <span>{i.title}</span>
          <p style={quiet}>{i.body}</p>
          <div style={row}>
            {i.action !== undefined && (
              <Button
                onPress={() => {
                  run(i);
                }}
              >
                {i.action.label}
              </Button>
            )}
            {i.itemIds[0] !== undefined && (
              <Button
                variant="secondary"
                onPress={() => {
                  useUi.getState().select(i.itemIds[0] ?? null);
                }}
              >
                {t('ai.show')}
              </Button>
            )}
            <IconButton
              label={t('ai.dismiss', { title: i.title })}
              icon="x"
              onPress={() => {
                reload({ id: i.id, stamp: i.stamp });
              }}
            />
          </div>
        </div>
      ))}
    </section>
  );
}

export function useAssistantData(): {
  state: AssistantState | undefined;
  insights: readonly Insight[];
  reload: (dismiss?: { id: string; stamp: string }) => void;
} {
  const [state, setState] = useState<AssistantState>();
  const [insights, setInsights] = useState<readonly Insight[]>([]);
  const reload = useCallback((dismiss?: { id: string; stamp: string }) => {
    void attempt(async () => {
      setState(await unwrap(api.assistant.state({})));
      setInsights(await unwrap(api.assistant.insights(dismiss === undefined ? {} : { dismiss })));
    });
  }, []);
  useEffect(() => {
    reload();
    const offChange = api.onChange(() => {
      reload();
    });
    const offAccount = api.onEvent((e) => {
      if (e.type === 'account') reload();
    });
    return () => {
      offChange();
      offAccount();
    };
  }, [reload]);
  return { state, insights, reload };
}

export function AssistantPane(): ReactNode {
  const { state, insights, reload } = useAssistantData();
  const { threadId, draft } = useAssistant();
  // Kept with the thread they belong to, so switching conversations never shows the wrong one.
  const [loaded, setLoaded] = useState<{ id: string; view: ThreadView }>();
  const [partial, setPartial] = useState({ id: '', text: '' });
  const view = loaded?.id === threadId ? loaded.view : undefined;
  const streaming = partial.id === threadId ? partial.text : '';
  const [sending, setSending] = useState(false);
  const [leftOut, setLeftOut] = useState<string>();
  const selected = useUi((s) => s.selection.itemId);
  const item = useItem(selected).data?.item;
  const context = item !== undefined && item.id !== leftOut ? item : undefined;
  const log = useRef<HTMLDivElement>(null);

  const read = useCallback((id: string) => {
    unwrap(api.assistant.thread({ id })).then(
      (next) => {
        setLoaded({ id, view: next });
        setPartial({ id, text: '' });
      },
      () => {
        // The remembered conversation is gone: start from a new one, quietly.
        useAssistant.setState({ threadId: null });
      },
    );
  }, []);

  useEffect(() => {
    if (threadId !== null) read(threadId);
    return api.onEvent((e) => {
      if (e.type !== 'assistant') return;
      const event = e.payload as AssistantEvent;
      if (event.delta === undefined) read(event.threadId);
      else {
        const id = event.threadId;
        const delta = event.delta;
        setPartial((p) => ({ id, text: p.id === id ? p.text + delta : delta }));
      }
    });
  }, [threadId, read]);

  useEffect(() => {
    // Only the conversation scrolls; scrollIntoView would drag the whole window along.
    const box = log.current;
    if (box && useAssistant.getState().threadId !== null) box.scrollTop = box.scrollHeight;
  }, [view, streaming]);

  // A deleted thread must not stay selected.
  useEffect(() => {
    if (state && threadId !== null && !state.threads.some((x) => x.id === threadId)) reload();
  }, [state, threadId, reload]);

  const busy = view?.busy === true || sending;
  const usable = state?.status === 'ready' && !state.needsNotice;

  const send = (value: string): void => {
    const asked = value.trim();
    if (asked === '' || busy || !usable) return;
    setSending(true);
    useAssistant.setState({ draft: '' });
    void (async () => {
      try {
        const { threadId: id } = await unwrap(
          api.assistant.send({
            threadId,
            text: asked,
            ...(context === undefined
              ? {}
              : { context: { itemId: context.id, label: context.title.slice(0, 200) } }),
          }),
        );
        useAssistant.setState({ threadId: id });
        read(id);
        reload();
      } catch (e) {
        useAssistant.setState({ draft: asked });
        reportError(e, t('ai.sendFailed'));
      } finally {
        setSending(false);
      }
    })();
  };

  if (state === undefined) return <p style={quiet}>{t('ai.loading')}</p>;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: '0 8px 8px',
        minBlockSize: 0,
        flex: 1,
      }}
    >
      <div style={row}>
        <Select
          label={t('ai.thread')}
          options={[
            { id: '', label: t('ai.newThread') },
            ...state.threads.map((x) => ({ id: x.id, label: x.title })),
          ]}
          value={threadId ?? ''}
          onChange={(k) => {
            useAssistant.setState({ threadId: k === null || k === '' ? null : String(k) });
          }}
        />
        {threadId !== null && (
          <IconButton
            label={t('ai.newThread')}
            icon="plus"
            onPress={() => {
              useAssistant.setState({ threadId: null });
            }}
          />
        )}
        {threadId !== null && (
          <IconButton
            label={t('ai.deleteThread')}
            icon="trash"
            onPress={() => {
              void attempt(async () => {
                await unwrap(api.assistant.manage({ action: 'delete', id: threadId }));
                useAssistant.setState({ threadId: null });
                reload();
              });
            }}
          />
        )}
      </div>

      {state.status !== 'ready' && (
        <InlineMessage tone="info">{t(`ai.${state.status}`)}</InlineMessage>
      )}
      {state.status === 'signedOut' && (
        <Button
          onPress={() => {
            openPage('settings');
          }}
        >
          {t('ai.openAccount')}
        </Button>
      )}
      {state.status === 'ready' && state.needsNotice && (
        <section style={card} aria-label={t('ai.noticeTitle')}>
          <strong>{t('ai.noticeTitle')}</strong>
          <p style={text}>{t('ai.noticeBody', { provider: state.provider ?? '' })}</p>
          <Button
            variant="primary"
            onPress={() => {
              void attempt(async () => {
                await unwrap(api.assistant.settings({ patch: { acceptNotice: true } }));
                reload();
              });
            }}
          >
            {t('ai.noticeAccept')}
          </Button>
        </section>
      )}

      <div
        ref={log}
        role="log"
        aria-label={t('ai.conversation')}
        aria-busy={busy}
        style={{ display: 'grid', alignContent: 'start', gap: 8, overflow: 'auto', flex: 1 }}
      >
        {threadId === null ? (
          <>
            {state.briefing !== null && (
              <section style={card} aria-label={t('ai.briefing')}>
                <strong>{t('ai.briefing')}</strong>
                <p style={text}>{state.briefing}</p>
              </section>
            )}
            <Insights insights={insights} reload={reload} />
            <div style={row}>
              {QUICK.map((key) => (
                <Button
                  key={key}
                  variant="secondary"
                  isDisabled={!usable || busy}
                  onPress={() => {
                    send(t(key));
                  }}
                >
                  {t(key)}
                </Button>
              ))}
            </div>
          </>
        ) : (
          view?.entries.map((e, i) => <Entry key={i} threadId={threadId} entry={e} />)
        )}
        {streaming !== '' && <p style={text}>{streaming}</p>}
        {busy && streaming === '' && <p style={quiet}>{t('ai.thinking')}</p>}
      </div>

      {context !== undefined && (
        <div style={row}>
          <span style={quiet}>{t('ai.about', { title: context.title })}</span>
          <IconButton
            label={t('ai.dropContext')}
            icon="x"
            onPress={() => {
              setLeftOut(context.id);
            }}
          />
        </div>
      )}
      <TextArea
        label={t('ai.message')}
        placeholder={t('ai.placeholder')}
        value={draft}
        isDisabled={!usable}
        onChange={(value) => {
          useAssistant.setState({ draft: value });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send(draft);
          }
        }}
      />
      <div style={row}>
        {busy ? (
          <Button
            onPress={() => {
              void attempt(() => unwrap(api.assistant.stop({})));
            }}
          >
            {t('ai.stop')}
          </Button>
        ) : (
          <Button
            variant="primary"
            isDisabled={!usable || draft.trim() === ''}
            onPress={() => {
              send(draft);
            }}
          >
            {t('ai.send')}
          </Button>
        )}
        {state.quota !== null && (
          <span style={quiet}>{t('ai.left', { count: state.quota.remaining })}</span>
        )}
      </div>
    </div>
  );
}
