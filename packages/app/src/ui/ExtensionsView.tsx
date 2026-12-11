/** The Extensions page: install with consent, review permissions, turn off, uninstall. */
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertDialog, Button, EmptyState, InlineMessage } from '@chrono/ui-kit';
import { CAPABILITY_INFO, type Capability } from '@chrono/protocol';
import type { ExtensionInfoDto, PendingInstallDto } from '../ipc/index.js';
import { api, unwrap } from './api.js';
import { attempt, notify } from './actions.js';
import { t } from './i18n.js';
import { installRequested } from './launch.js';
import { queryClient } from './queries.js';
import { ExploreView } from './ExploreView.js';
import { useExtensionsTab } from './ExtensionsNav.js';
import { ExtensionSettings } from './extensionUi.js';

const KEY = ['extensions'] as const;
const refresh = (): void => void queryClient.invalidateQueries({ queryKey: KEY });

const newTag = (): string => ` (${t('ext.new')})`;
const joined = (a: string, b: string): string => `${a} — ${b}`;
const summary = (e: ExtensionInfoDto): string => ` ${e.version} · ${t(`ext.status.${e.status}`)}`;

const card = {
  border: '1px solid var(--chrono-color-border, #8884)',
  borderRadius: 8,
  padding: 12,
  display: 'grid',
  gap: 8,
} as const;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;

interface Choice {
  readonly capabilities: ReadonlySet<string>;
  readonly origins: ReadonlySet<string>;
  readonly manageOwnItems: boolean;
}

const toggled = (set: ReadonlySet<string>, value: string): Set<string> => {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
};

const approvalOf = (c: Choice) => ({
  capabilities: [...c.capabilities],
  origins: c.capabilities.has('network') ? [...c.origins] : [],
  manageOwnItems: c.manageOwnItems,
});

function Check(props: {
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onChange?: () => void;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <label style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
      <input
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={props.onChange}
      />
      <span>{props.children}</span>
    </label>
  );
}

/** Required capabilities are shown locked; optional ones and websites are the user's choice. */
function Permissions(props: {
  readonly required: readonly string[];
  readonly optional: readonly string[];
  readonly origins: readonly string[];
  readonly fresh?: ReadonlySet<string>;
  readonly choice: Choice;
  readonly onChange: (c: Choice) => void;
}): ReactNode {
  const { choice, onChange } = props;
  const item = (cap: string, locked: boolean): ReactNode => {
    const info = CAPABILITY_INFO[cap as Capability];
    return (
      <Check
        key={cap}
        checked={choice.capabilities.has(cap)}
        disabled={locked}
        onChange={() => {
          onChange({ ...choice, capabilities: toggled(choice.capabilities, cap) });
        }}
      >
        <strong>{info.title}</strong>
        {props.fresh?.has(cap) === true && <em>{newTag()}</em>}
        <span style={{ opacity: 0.7 }}>{joined('', info.description)}</span>
      </Check>
    );
  };
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      {props.required.length > 0 && <strong>{t('ext.required')}</strong>}
      {props.required.map((c) => item(c, true))}
      {props.optional.length > 0 && <strong>{t('ext.optional')}</strong>}
      {props.optional.map((c) => item(c, false))}
      {props.origins.length > 0 && <strong>{t('ext.websites')}</strong>}
      {props.origins.map((o) => (
        <Check
          key={o}
          checked={choice.origins.has(o)}
          onChange={() => {
            onChange({ ...choice, origins: toggled(choice.origins, o) });
          }}
        >
          {o}
          {props.fresh?.has(o) === true && <em>{newTag()}</em>}
        </Check>
      ))}
      <Check
        checked={choice.manageOwnItems}
        onChange={() => {
          onChange({ ...choice, manageOwnItems: !choice.manageOwnItems });
        }}
      >
        {t('ext.own')}
      </Check>
    </div>
  );
}

function Consent(props: {
  readonly pending: PendingInstallDto;
  readonly current: ExtensionInfoDto | undefined;
  readonly onDone: () => void;
}): ReactNode {
  const p = props.pending;
  // Least privilege: only what is required, plus what an earlier version already had.
  const [choice, setChoice] = useState<Choice>(() => ({
    capabilities: new Set([
      ...p.required,
      ...p.optional.filter((c) => props.current?.approved.includes(c) === true),
    ]),
    origins: new Set(
      p.origins.filter((o) => props.current?.approvedOrigins.includes(o) ?? p.escalation === null),
    ),
    manageOwnItems: props.current?.manageOwnItems ?? true,
  }));
  const fresh = new Set([...(p.escalation?.capabilities ?? []), ...(p.escalation?.origins ?? [])]);
  return (
    <section style={card} aria-label={t('ext.install')}>
      <h2 style={{ margin: 0, fontSize: 16 }}>
        {p.installedVersion === null
          ? t('ext.consentTitle', { name: p.name, version: p.version })
          : t('ext.updateTitle', { name: p.name, from: p.installedVersion, version: p.version })}
      </h2>
      <span>{joined(p.id, p.description)}</span>
      {p.dev && <strong role="alert">{t('ext.devWarning')}</strong>}
      {fresh.size > 0 && <strong role="alert">{t('ext.escalation')}</strong>}
      <Permissions
        required={p.required}
        optional={p.optional}
        origins={p.origins}
        fresh={fresh}
        choice={choice}
        onChange={setChoice}
      />
      {p.disclosures.map((d) => (
        <span key={d.origin} style={{ opacity: 0.8 }}>
          {t('ext.sends', {
            data: d.dataCategories.join(', '),
            origin: d.origin,
            purpose: d.purpose,
          })}
        </span>
      ))}
      {p.warnings.map((w) => (
        <span key={w}>{w}</span>
      ))}
      <div style={row}>
        <Button
          onPress={() => {
            void attempt(async () => {
              const info = await unwrap(
                api.extensions.install({ token: p.token, ...approvalOf(choice) }),
              );
              notify({ title: t('ext.installed', { name: info.name }) });
              refresh();
              props.onDone();
            }, t('ext.failed'));
          }}
        >
          {t('ext.install')}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            void api.extensions.cancelPending({ token: p.token });
            props.onDone();
          }}
        >
          {t('ext.cancel')}
        </Button>
      </div>
    </section>
  );
}

function Docs({ id }: { readonly id: string }): ReactNode {
  const docs = useQuery({
    queryKey: [...KEY, id, 'docs'],
    queryFn: () => unwrap(api.extensions.docs({ id })),
  });
  const parts = [
    [t('ext.readme'), docs.data?.readme],
    [t('ext.changelog'), docs.data?.changelog],
  ] as const;
  return parts.map(([title, text]) =>
    text === undefined || text === '' ? null : (
      <details key={title}>
        <summary>{title}</summary>
        <pre style={{ whiteSpace: 'pre-wrap', maxBlockSize: 240, overflow: 'auto' }}>{text}</pre>
      </details>
    ),
  );
}

function Activity({ id }: { readonly id: string }): ReactNode {
  const audit = useQuery({
    queryKey: [...KEY, id, 'audit'],
    queryFn: () => unwrap(api.extensions.audit({ id })),
  });
  const entries = (audit.data?.entries ?? []) as {
    at: string;
    method: string;
    outcome: string;
    code: string | null;
  }[];
  if (entries.length === 0) return <span style={{ opacity: 0.7 }}>{t('ext.noActivity')}</span>;
  return (
    <ul style={{ margin: 0, maxBlockSize: 160, overflow: 'auto', fontSize: 12 }}>
      {entries.slice(0, 50).map((e, i) => (
        <li key={`${e.at}-${String(i)}`}>
          {e.at} {e.method} {e.outcome} {e.code}
        </li>
      ))}
    </ul>
  );
}

function Installed({
  ext,
  waiting,
  revoked,
  onPending,
}: {
  readonly ext: ExtensionInfoDto;
  /** A newer version that asks for more than was agreed. */
  readonly waiting: string | undefined;
  /** Why the store took this version back. */
  readonly revoked: string | undefined;
  readonly onPending: (pending: PendingInstallDto) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [deleteItems, setDeleteItems] = useState(false);
  const [edit, setEdit] = useState<Choice>();
  const choice = edit ?? {
    capabilities: new Set(ext.approved),
    origins: new Set(ext.approvedOrigins),
    manageOwnItems: ext.manageOwnItems,
  };
  const act = (run: () => Promise<unknown>): void => {
    void attempt(async () => {
      await run();
      refresh();
    }, t('ext.failed'));
  };
  const on = ext.status === 'active';
  return (
    <li style={card}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <span>
          <strong>{ext.name}</strong>
          {summary(ext)}
          {ext.runtime === 'running' && ` · ${t('ext.running')}`}
          {ext.dev && ` · ${t('ext.dev')}`}
        </span>
        <span style={row}>
          {on &&
            ext.contributes.commands.map((c) => (
              <Button
                key={c.id}
                variant="secondary"
                onPress={() => {
                  act(async () => {
                    const r = await unwrap(
                      api.extensions.runCommand({ id: ext.id, command: c.id }),
                    );
                    if (!r.ran) notify({ title: t('ext.notRun') });
                  });
                }}
              >
                {t('ext.run', { title: c.title })}
              </Button>
            ))}
          <Button
            variant="secondary"
            onPress={() => {
              setOpen(!open);
            }}
          >
            {t('ext.permissions')}
          </Button>
          <Button
            variant="secondary"
            onPress={() => {
              act(() => unwrap(api.extensions.setEnabled({ id: ext.id, enabled: !on })));
            }}
          >
            {on ? t('ext.disable') : t('ext.enable')}
          </Button>
          {ext.previousVersion !== null && (
            <Button
              variant="secondary"
              onPress={() => {
                act(() => unwrap(api.extensions.rollback({ id: ext.id })));
              }}
            >
              {t('ext.rollback', { version: ext.previousVersion })}
            </Button>
          )}
          <Button
            variant="secondary"
            onPress={() => {
              setRemoving(true);
            }}
          >
            {t('ext.uninstall')}
          </Button>
        </span>
      </div>
      <span style={{ opacity: 0.7 }}>{ext.description}</span>
      {revoked !== undefined && (
        <InlineMessage tone="danger">{t('store.revoked', { reason: revoked })}</InlineMessage>
      )}
      {waiting !== undefined && (
        <div style={row}>
          <InlineMessage tone="warning">{t('store.waiting', { version: waiting })}</InlineMessage>
          <Button
            onPress={() => {
              act(async () => {
                const r = await unwrap(api.extensions.storeInstall({ id: ext.id }));
                onPending(r.pending);
              });
            }}
          >
            {t('store.review')}
          </Button>
        </div>
      )}
      {open && (
        <>
          <Permissions
            required={ext.required}
            optional={ext.optional}
            origins={ext.origins}
            choice={choice}
            onChange={setEdit}
          />
          <div style={row}>
            <Button
              isDisabled={edit === undefined}
              onPress={() => {
                act(async () => {
                  await unwrap(api.extensions.setApproval({ id: ext.id, ...approvalOf(choice) }));
                  setEdit(undefined);
                  notify({ title: t('ext.saved') });
                });
              }}
            >
              {t('ext.save')}
            </Button>
          </div>
          <ExtensionSettings id={ext.id} />
          <span style={{ opacity: 0.7 }}>
            {t('ext.stats', {
              memory: ext.stats.memoryMb ?? 0,
              busy: ext.stats.inFlight,
              crashes: ext.stats.crashes,
            })}
          </span>
          <Docs id={ext.id} />
          <strong>{t('ext.activity')}</strong>
          <Activity id={ext.id} />
        </>
      )}
      <AlertDialog
        title={t('ext.uninstallTitle', { name: ext.name })}
        isOpen={removing}
        onOpenChange={setRemoving}
        confirmLabel={t('ext.uninstall')}
        tone="danger"
        onConfirm={() => {
          setRemoving(false);
          act(() => unwrap(api.extensions.uninstall({ id: ext.id, deleteItems })));
        }}
      >
        {t('ext.uninstallBody')}
        <Check
          checked={deleteItems}
          onChange={() => {
            setDeleteItems(!deleteItems);
          }}
        >
          {t('ext.deleteItems')}
        </Check>
      </AlertDialog>
    </li>
  );
}

export function ExtensionsView(): ReactNode {
  const list = useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api.extensions.list({})),
    refetchInterval: 3000,
  });
  const [pending, setPending] = useState<PendingInstallDto>();
  const tab = useExtensionsTab((s) => s.tab);
  const store = useQuery({
    queryKey: [...KEY, 'store-status'],
    queryFn: () => unwrap(api.extensions.storeStatus({})),
    refetchInterval: 5000,
  });
  const check = (): void => {
    void attempt(async () => {
      await unwrap(api.extensions.storeStatus({ check: true }));
      refresh();
      notify({ title: t('store.checked') });
    }, t('ext.failed'));
  };
  const pick = (kind: 'zip' | 'folder' | 'startup'): void => {
    void attempt(async () => {
      const r = await unwrap(api.extensions.pickPackage({ kind }));
      if (r.pending !== null) setPending(r.pending);
    }, t('ext.failed'));
  };
  useEffect(() => {
    // Main hands the file over once; the consent dialog is the same as for a picked one.
    if (installRequested) pick('startup');
  }, []);
  const items = list.data ?? [];
  // Emergency stop: every extension off at once; each can be turned on again by itself.
  const stopAll = (): void => {
    void attempt(async () => {
      for (const e of items.filter((x) => x.status === 'active')) {
        await unwrap(api.extensions.setEnabled({ id: e.id, enabled: false }));
      }
      await list.refetch();
    }, t('ext.failed'));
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
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0, fontSize: 18 }}>
          {tab === 'explore' ? t('ext.tabExplore') : t('ext.title')}
        </h1>
        <span style={row}>
          {tab === 'installed' && store.data?.signedIn === true && items.length > 0 && (
            <Button variant="secondary" onPress={check}>
              {t('store.check')}
            </Button>
          )}
          {items.some((e) => e.status === 'active') && (
            <Button variant="secondary" onPress={stopAll}>
              {t('ext.stopAll')}
            </Button>
          )}
          <Button
            onPress={() => {
              pick('zip');
            }}
          >
            {t('ext.installZip')}
          </Button>
          {api.platform !== 'web' && (
            <Button
              variant="secondary"
              onPress={() => {
                pick('folder');
              }}
            >
              {t('ext.installFolder')}
            </Button>
          )}
        </span>
      </div>
      {pending !== undefined && (
        <Consent
          key={pending.token}
          pending={pending}
          current={items.find((e) => e.id === pending.id)}
          onDone={() => {
            setPending(undefined);
          }}
        />
      )}
      {tab === 'explore' ? (
        <ExploreView installed={items} onPending={setPending} />
      ) : (
        <>
          {items.length === 0 && pending === undefined && (
            <EmptyState title={t('ext.none')}>{t('ext.noneHelp')}</EmptyState>
          )}
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
            {items.map((e) => (
              <Installed
                key={e.id}
                ext={e}
                waiting={store.data?.waiting.find((w) => w.id === e.id)?.version}
                revoked={store.data?.revoked.find((r) => r.id === e.id)?.reason}
                onPending={setPending}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
