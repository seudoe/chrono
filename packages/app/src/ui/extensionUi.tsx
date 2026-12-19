/**
 * What extensions contribute to the app's own screens (prompt 05 §9). Everything here renders
 * data from the manifest or values the main process already cleaned; no extension markup.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Dialog, JsonSchemaForm, type JsonSchemaFormProps } from '@synqroy/ui-kit';
import { CAPABILITY_INFO, type Capability } from '@synqroy/protocol';
import type { ExtensionPromptDto, ExtensionUiDto, ExtensionUiEvent } from '../ipc/index.js';
import { api, unwrap } from './api.js';
import { attempt, notify } from './actions.js';
import { t } from './i18n.js';
import { openPage, revealView } from './layoutActions.js';
import { queryClient } from './queries.js';
import { extViewId } from './views.js';

const KEY = ['ext-ui'] as const;
const EMPTY: ExtensionUiDto = {
  commands: [],
  menus: [],
  statusItems: [],
  progress: [],
  views: [],
  keybindings: [],
  itemFields: [],
  prompts: [],
};

export function useExtensionUi(): ExtensionUiDto {
  const q = useQuery({ queryKey: KEY, queryFn: () => unwrap(api.extensions.ui({})) });
  return q.data ?? EMPTY;
}

/** `views.reveal`: a main-view page opens, a tab shows wherever the person keeps it. */
function revealExtensionView(extensionId: string, viewId: string): void {
  const view = queryClient
    .getQueryData<ExtensionUiDto>(KEY)
    ?.views.find((v) => v.extensionId === extensionId && v.id === viewId);
  if (view === undefined) return;
  if (view.location === 'main') openPage(`view:${extensionId}:${viewId}`);
  else revealView(extViewId(view));
}

/** Keeps the snapshot fresh and shows messages the main process forwards. */
export function useExtensionEvents(): void {
  useEffect(
    () =>
      api.onEvent((e) => {
        if (e.type !== 'ext-ui') return;
        const event = e.payload as ExtensionUiEvent;
        if (event.type === 'changed') void queryClient.invalidateQueries({ queryKey: KEY });
        if (event.type === 'reveal') revealExtensionView(event.extensionId, event.viewId);
        if (event.type === 'message') {
          notify({
            title: event.text,
            ...(event.level === 'error' ? { tone: 'danger' as const } : {}),
          });
        }
      }),
    [],
  );
}

export function runExtensionCommand(id: string, command: string, args: string[] = []): void {
  void attempt(async () => {
    const r = await unwrap(api.extensions.runCommand({ id, command, args }));
    if (!r.ran) notify({ title: t('ext.notRun') });
  }, t('ext.failed'));
}

/** Buttons for one menu location; `arg` is the id of what the menu is about. */
export function ExtensionMenu(props: {
  readonly location: string;
  readonly extensionId?: string;
  readonly arg?: string;
}): ReactNode {
  const entries = useExtensionUi().menus.filter(
    (m) =>
      m.location === props.location &&
      (props.extensionId === undefined || m.extensionId === props.extensionId),
  );
  if (entries.length === 0) return null;
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingBlock: 4 }}>
      {entries.map((m) => (
        <Button
          key={`${m.extensionId}/${m.command}`}
          variant="secondary"
          onPress={() => {
            runExtensionCommand(
              m.extensionId,
              m.command,
              props.arg === undefined ? [] : [props.arg],
            );
          }}
        >
          {m.title}
        </Button>
      ))}
    </div>
  );
}

function resolvePointer(data: unknown, pointer: string): unknown {
  let at = data;
  for (const raw of pointer.split('/').slice(1)) {
    const key = raw.replaceAll('~1', '/').replaceAll('~0', '~');
    if (typeof at !== 'object' || at === null || !Object.hasOwn(at, key)) return undefined;
    at = (at as Record<string, unknown>)[key];
  }
  return at;
}

const fieldRow = (label: string, value: string): string => `${label}: ${value}`;

/** Read-only rows for the public metadata an extension keeps on an item. */
export function ExtensionFields(props: {
  readonly metadata: Readonly<Record<string, { visibility: string; data: unknown }>>;
}): ReactNode {
  const rows = useExtensionUi().itemFields.flatMap((f) => {
    const entry = props.metadata[f.extensionId];
    if (entry?.visibility !== 'public') return [];
    const v = resolvePointer(entry.data, f.pointer);
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') return [];
    return [{ key: `${f.extensionId}${f.pointer}`, field: f, value: String(v).slice(0, 500) }];
  });
  return (
    <>
      {rows.map((r) =>
        r.field.type === 'url' ? (
          <Button
            key={r.key}
            variant="secondary"
            onPress={() => {
              void api.shell.openExternal({ url: r.value });
            }}
          >
            {fieldRow(r.field.label, r.value)}
          </Button>
        ) : (
          <p key={r.key} style={{ margin: 0 }}>
            {fieldRow(r.field.label, r.value)}
          </p>
        ),
      )}
    </>
  );
}

function Prompt({ prompt }: { readonly prompt: ExtensionPromptDto }): ReactNode {
  const [text, setText] = useState(prompt.kind === 'input' ? prompt.value : '');
  const reply = (value: string | null): void => {
    void api.extensions.answer({ promptId: prompt.promptId, value }).then(() => {
      void queryClient.invalidateQueries({ queryKey: KEY });
    });
  };
  const info =
    prompt.kind === 'permission' ? CAPABILITY_INFO[prompt.title as Capability] : undefined;
  const title =
    prompt.kind === 'permission'
      ? t('ext.askPermission', { name: prompt.extensionName })
      : t('ext.asks', { name: prompt.extensionName });
  return (
    <Dialog
      title={title}
      isOpen
      onOpenChange={(open) => {
        if (!open) reply(null);
      }}
      actions={
        <>
          <Button
            variant="secondary"
            onPress={() => {
              reply(null);
            }}
          >
            {t('ext.cancel')}
          </Button>
          {prompt.kind !== 'pick' && prompt.kind !== 'device' && (
            <Button
              onPress={() => {
                reply(prompt.kind === 'input' ? text : 'allow');
              }}
            >
              {prompt.kind === 'input' ? t('ext.ok') : t('ext.allow')}
            </Button>
          )}
        </>
      }
    >
      <div style={{ display: 'grid', gap: 8 }}>
        {info === undefined ? (
          prompt.title !== '' && <strong>{prompt.title}</strong>
        ) : (
          <>
            <strong>{info.title}</strong>
            <span>{info.description}</span>
            {prompt.value !== '' && <blockquote>{prompt.value}</blockquote>}
          </>
        )}
        {(prompt.kind === 'consent' || prompt.kind === 'device') && <span>{prompt.value}</span>}
        {prompt.kind === 'input' && (
          <input
            aria-label={prompt.title}
            type={prompt.password ? 'password' : 'text'}
            value={text}
            maxLength={500}
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        )}
        {prompt.kind === 'pick' && (
          <div style={{ display: 'grid', gap: 4, maxBlockSize: 320, overflow: 'auto' }}>
            {prompt.items.map((i) => (
              <Button
                key={i.id}
                variant="secondary"
                onPress={() => {
                  reply(i.id);
                }}
              >
                {i.description === '' ? i.label : fieldRow(i.label, i.description)}
              </Button>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** One question at a time, oldest first. */
export function ExtensionPrompts(): ReactNode {
  const first = useExtensionUi().prompts[0];
  return first === undefined ? null : <Prompt key={first.promptId} prompt={first} />;
}

/** The settings an extension declared; each change is validated by the data service. */
export function ExtensionSettings({ id }: { readonly id: string }): ReactNode {
  const key = ['ext-settings', id] as const;
  const q = useQuery({ queryKey: key, queryFn: () => unwrap(api.extensions.settings({ id })) });
  const data = q.data;
  if (data === undefined || Object.keys(data.properties).length === 0) return null;
  const schema = {
    type: 'object',
    properties: data.properties,
  } as unknown as JsonSchemaFormProps['schema'];
  return (
    <>
      <strong>{t('ext.settings')}</strong>
      <JsonSchemaForm
        schema={schema}
        value={data.values as JsonSchemaFormProps['value']}
        onChange={(next) => {
          const changed = Object.entries(next as Record<string, unknown>).filter(
            ([k, v]) => JSON.stringify(v) !== JSON.stringify(data.values[k]),
          );
          queryClient.setQueryData(key, { ...data, values: next });
          for (const [k, value] of changed) {
            void api.extensions.setSetting({ id, key: k, value }).then((r) => {
              // The form shows its own validation; reload what is really stored.
              if (!r.ok) void queryClient.invalidateQueries({ queryKey: key });
            });
          }
        }}
      />
    </>
  );
}

/** True once the first snapshot of what extensions contribute has arrived. */
export function useExtensionUiReady(): boolean {
  return useQuery({ queryKey: KEY, queryFn: () => unwrap(api.extensions.ui({})) }).isSuccess;
}
