/** The list of conversations, and what can be done with one. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertDialog, Button, IconButton, MenuButton, type MenuEntry } from '@synqroy/ui-kit';
import type { AssistantState } from '../ipc/assistant.js';
import { attempt, notify, reportError } from './actions.js';
import { api, unwrap } from './api.js';
import { activity, copyText } from './assistantEntries.js';
import { useAssistant } from './assistantStore.js';
import { t } from './i18n.js';

export type Conversation = AssistantState['threads'][number];

export interface ThreadActions {
  readonly entries: (thread: Conversation) => readonly MenuEntry[];
  readonly run: (action: string, thread: Conversation) => void;
  readonly rename: (id: string, title: string) => void;
  /** The question asked before something is deleted. */
  readonly dialog: ReactNode;
  readonly clear: () => void;
}

/** A conversation as plain text, for the clipboard. */
async function transcript(id: string): Promise<string> {
  const { entries } = await unwrap(api.assistant.thread({ id }));
  return entries
    .flatMap((e) => {
      if (e.type === 'user') return [t('ai.you', { text: e.text })];
      if (e.type === 'assistant') return [t('ai.them', { text: e.text })];
      if (e.type === 'activity') return [`(${activity(e.tool)})`];
      if (e.type === 'proposal') return [`[${e.proposal.title}]`];
      return [];
    })
    .join('\n\n');
}

export function useThreadActions(
  reload: () => void,
  onRename: (id: string) => void,
): ThreadActions {
  // undefined: no question open; null: about all of them.
  const [doomed, setDoomed] = useState<Conversation | null>();
  const manage = (input: Parameters<typeof api.assistant.manage>[0]): void => {
    void attempt(async () => {
      await unwrap(api.assistant.manage(input));
      reload();
    });
  };
  return {
    entries: (thread) => [
      { id: 'rename', label: t('ai.rename'), icon: 'pencil' },
      thread.pinned
        ? { id: 'unpin', label: t('ai.unpin'), icon: 'pin' }
        : { id: 'pin', label: t('ai.pin'), icon: 'pin' },
      { id: 'copy', label: t('ai.copyThread'), icon: 'copy' },
      { kind: 'separator', id: 'line' },
      { id: 'delete', label: t('ai.delete'), icon: 'trash' },
    ],
    run: (action, thread) => {
      if (action === 'rename') onRename(thread.id);
      else if (action === 'pin' || action === 'unpin') manage({ action, id: thread.id });
      else if (action === 'copy') {
        void attempt(async () => {
          copyText(await transcript(thread.id));
        });
      } else setDoomed(thread);
    },
    rename: (id, title) => {
      manage({ action: 'rename', id, title });
    },
    clear: () => {
      setDoomed(null);
    },
    dialog: (
      <AlertDialog
        isOpen={doomed !== undefined}
        onOpenChange={(open) => {
          if (!open) setDoomed(undefined);
        }}
        title={doomed ? t('ai.deleteTitle', { title: doomed.title }) : t('ai.deleteAllTitle')}
        confirmLabel={doomed ? t('ai.delete') : t('ai.deleteAll')}
        tone="danger"
        onConfirm={() => {
          if (doomed === null) {
            manage({ action: 'clear' });
            useAssistant.setState({ threadId: null });
          } else if (doomed) {
            manage({ action: 'delete', id: doomed.id });
            if (useAssistant.getState().threadId === doomed.id) {
              useAssistant.setState({ threadId: null });
            }
          }
          setDoomed(undefined);
        }}
      >
        {t('ai.deleteBody')}
      </AlertDialog>
    ),
  };
}

/** A name being edited in place: Enter keeps it, Escape leaves it as it was. */
function NameField({
  initial,
  onDone,
}: {
  readonly initial: string;
  readonly onDone: (title: string | undefined) => void;
}): ReactNode {
  const [value, setValue] = useState(initial);
  const box = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (title: string | undefined): void => {
    if (done.current) return;
    done.current = true;
    onDone(title);
  };
  const keep = (): void => {
    finish(value.trim() === '' ? undefined : value);
  };
  useEffect(() => {
    // After the menu that asked for this has handed the focus back.
    const timer = setTimeout(() => {
      box.current?.focus();
      box.current?.select();
    }, 50);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  return (
    <input
      ref={box}
      aria-label={t('ai.rename')}
      value={value}
      maxLength={80}
      onChange={(e) => {
        setValue(e.target.value);
      }}
      onBlur={keep}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') keep();
        if (e.key === 'Escape') finish(undefined);
      }}
    />
  );
}

function groupOf(thread: Conversation, today: string): string {
  if (thread.pinned) return t('ai.pinned');
  return new Date(thread.updatedAt).toDateString() === today ? t('ai.today') : t('ai.earlier');
}

export function ThreadDrawer({
  threads,
  current,
  renaming,
  setRenaming,
  actions,
  onClose,
  onSynced,
}: {
  readonly threads: readonly Conversation[];
  readonly current: string | null;
  readonly renaming: string | undefined;
  readonly setRenaming: (id: string | undefined) => void;
  readonly actions: ThreadActions;
  readonly onClose: () => void;
  readonly onSynced: () => void;
}): ReactNode {
  const open = (id: string | null): void => {
    useAssistant.setState({ threadId: id });
    onClose();
  };
  useEffect(() => {
    const escape = (e: KeyboardEvent): void => {
      // A menu, a dialog or the name field takes Escape for itself first.
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
    };
  }, [onClose]);
  const [syncing, setSyncing] = useState(false);
  const refresh = (): void => {
    setSyncing(true);
    void (async () => {
      try {
        await unwrap(api.assistant.manage({ action: 'sync' }));
        notify({ title: t('ai.synced') });
      } catch (e) {
        reportError(e, t('ai.syncFailed'));
      } finally {
        setSyncing(false);
        onSynced();
      }
    })();
  };
  const today = new Date().toDateString();
  return (
    <>
      <button
        type="button"
        className="synqroy-chat-shade"
        aria-label={t('ai.closeList')}
        tabIndex={-1}
        onClick={onClose}
      />
      <nav className="synqroy-chat-drawer" aria-label={t('ai.conversations')}>
        <div className="synqroy-chat-head">
          <IconButton label={t('ai.closeList')} icon="x" onPress={onClose} />
          <h2 className="synqroy-chat-title">{t('ai.conversations')}</h2>
          <IconButton
            label={t('ai.refresh')}
            icon="refresh"
            className={syncing ? 'synqroy-chat-spinning' : undefined}
            isDisabled={syncing}
            onPress={refresh}
          />
          <IconButton
            label={t('ai.newThread')}
            icon="plus"
            onPress={() => {
              open(null);
            }}
          />
        </div>
        <ul className="synqroy-chat-list">
          {threads.length === 0 && <li className="synqroy-chat-group">{t('ai.noThreads')}</li>}
          {threads.map((x, i) => {
            const group = groupOf(x, today);
            const before = threads[i - 1];
            return (
              <li key={x.id}>
                {(before === undefined || groupOf(before, today) !== group) && (
                  <div className="synqroy-chat-group">{group}</div>
                )}
                <div className="synqroy-chat-row" data-current={x.id === current || undefined}>
                  {renaming === x.id ? (
                    <NameField
                      initial={x.title}
                      onDone={(title) => {
                        setRenaming(undefined);
                        if (title !== undefined) actions.rename(x.id, title);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="synqroy-chat-pick"
                      title={x.title}
                      aria-current={x.id === current || undefined}
                      onClick={() => {
                        open(x.id);
                      }}
                    >
                      {x.title}
                    </button>
                  )}
                  <MenuButton
                    label={t('ai.options', { title: x.title })}
                    entries={actions.entries(x)}
                    onAction={(action) => {
                      actions.run(action, x);
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        {threads.length > 0 && (
          <div className="synqroy-chat-foot">
            <Button variant="secondary" onPress={actions.clear}>
              {t('ai.deleteAll')}
            </Button>
          </div>
        )}
      </nav>
    </>
  );
}
