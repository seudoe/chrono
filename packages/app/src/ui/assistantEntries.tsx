/** What a conversation is made of: messages, suggestions to confirm, and things worth a look. */
import { useState, type ReactNode } from 'react';
import { Button, IconButton, InlineMessage } from '@synqroy/ui-kit';
import type { Insight, Proposal, ThreadEntry } from '../ipc/assistant.js';
import { attempt, notify } from './actions.js';
import { api, unwrap } from './api.js';
import { t } from './i18n.js';
import { Markdown } from './Markdown.js';
import { useUi } from './store.js';

const NOTES = { stopped: 'ai.stopped', limit: 'ai.limit', cut_off: 'ai.cutOff' } as const;

export function copyText(value: string): void {
  void attempt(async () => {
    await navigator.clipboard.writeText(value);
    notify({ title: t('ai.copied') });
  });
}

/** What the model looked at on the way to an answer. */
export function activity(tool: string): string {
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
    <section className="synqroy-chat-card" aria-label={proposal.title}>
      <strong>{proposal.title}</strong>
      {proposal.rationale !== undefined && (
        <p className="synqroy-chat-quiet">{proposal.rationale}</p>
      )}
      <ul style={{ margin: 0, paddingInlineStart: 16, display: 'grid', gap: 4 }}>
        {rows.slice(0, 30).map((r, i) => (
          <li key={i}>
            <span>
              {r.title} <span className="synqroy-chat-quiet">{r.detail}</span>
            </span>
            {r.changes.map((c) => (
              <div key={c.field} className="synqroy-chat-quiet">
                {t('ai.field', { field: c.field })} <del>{c.before}</del>{' '}
                {t('ai.becomes', { value: c.after })}
              </div>
            ))}
            {r.conflicts.length > 0 && (
              <div className="synqroy-chat-quiet">
                {t('ai.overlaps', { titles: r.conflicts.join(', ') })}
              </div>
            )}
          </li>
        ))}
      </ul>
      {rows.length > 30 && (
        <p className="synqroy-chat-quiet">{t('ai.more', { count: rows.length - 30 })}</p>
      )}
      {proposal.error !== undefined && (
        <InlineMessage tone="danger">{proposal.error}</InlineMessage>
      )}
      {confirming && proposal.warning !== undefined && (
        <InlineMessage tone="warning">{proposal.warning}</InlineMessage>
      )}
      <div className="synqroy-chat-tools">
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
            <span role="status" className="synqroy-chat-quiet">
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

export function Answer({ text }: { readonly text: string }): ReactNode {
  return <Markdown source={text} plainLinks />;
}

export function Entry({
  threadId,
  entry,
  onRetry,
}: {
  readonly threadId: string;
  readonly entry: Exclude<ThreadEntry, { type: 'activity' }>;
  /** Given for a failure that can still be asked again. */
  readonly onRetry?: (() => void) | undefined;
}): ReactNode {
  switch (entry.type) {
    case 'user':
      return (
        <div className="synqroy-chat-user">
          {entry.context !== undefined && (
            <p className="synqroy-chat-quiet">{t('ai.about', { title: entry.context })}</p>
          )}
          {entry.text}
        </div>
      );
    case 'assistant':
      return (
        <div className="synqroy-chat-answer">
          <Answer text={entry.text} />
          {entry.note !== undefined && <p className="synqroy-chat-quiet">{t(NOTES[entry.note])}</p>}
          <div className="synqroy-chat-tools">
            {entry.refs?.map((r) => (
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
            {entry.text !== '' && (
              <IconButton
                label={t('ai.copyAnswer')}
                icon="copy"
                onPress={() => {
                  copyText(entry.text);
                }}
              />
            )}
          </div>
        </div>
      );
    case 'proposal':
      return <Card threadId={threadId} proposal={entry.proposal} />;
    case 'error':
      return (
        <div className="synqroy-chat-answer">
          <InlineMessage tone="danger">{entry.message}</InlineMessage>
          {onRetry !== undefined && (
            <div className="synqroy-chat-tools">
              <Button onPress={onRetry}>{t('ai.retry')}</Button>
            </div>
          )}
        </div>
      );
  }
}

/** Things worth a look, found on this device without the model. */
export function Insights({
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
        <div key={i.id} className="synqroy-chat-card">
          <span>{i.title}</span>
          <p className="synqroy-chat-quiet">{i.body}</p>
          <div className="synqroy-chat-tools">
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
