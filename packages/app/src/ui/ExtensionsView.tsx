/** Permissions, uninstall and the install consent of extensions. */
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertDialog, Button } from '@kalends/ui-kit';
import { CAPABILITY_INFO, type Capability } from '@kalends/protocol';
import type { ExtensionInfoDto, PendingInstallDto } from '../ipc/index.js';
import { api, unwrap } from './api.js';
import { attempt, notify } from './actions.js';
import { t } from './i18n.js';
import { useInstall } from './installFlow.js';
import { closePage, openPage } from './layoutActions.js';
import { queryClient } from './queries.js';

export const KEY = ['extensions'] as const;
export const refresh = (): void => void queryClient.invalidateQueries({ queryKey: KEY });

const newTag = (): string => ` (${t('ext.new')})`;
const joined = (a: string, b: string): string => `${a} — ${b}`;

const card = {
  border: '1px solid var(--kalends-color-border, #8884)',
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
  readonly onDone: (installed: boolean) => void;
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
              props.onDone(true);
            }, t('ext.failed'));
          }}
        >
          {t('ext.install')}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            void api.extensions.cancelPending({ token: p.token });
            props.onDone(false);
          }}
        >
          {t('ext.cancel')}
        </Button>
      </div>
    </section>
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

/** What an installed extension may do, editable, and what it has done. */
export function PermissionsPanel({ ext }: { readonly ext: ExtensionInfoDto }): ReactNode {
  const [edit, setEdit] = useState<Choice>();
  const choice = edit ?? {
    capabilities: new Set(ext.approved),
    origins: new Set(ext.approvedOrigins),
    manageOwnItems: ext.manageOwnItems,
  };
  return (
    <div style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
      <Permissions
        required={ext.required}
        optional={ext.optional}
        origins={ext.origins}
        choice={choice}
        onChange={setEdit}
      />
      <Button
        isDisabled={edit === undefined}
        onPress={() => {
          void attempt(async () => {
            await unwrap(api.extensions.setApproval({ id: ext.id, ...approvalOf(choice) }));
            setEdit(undefined);
            notify({ title: t('ext.saved') });
            refresh();
          }, t('ext.failed'));
        }}
      >
        {t('ext.save')}
      </Button>
      {ext.approved.some((c) => c === 'items.lock' || c === 'items.provide') && (
        <Button
          variant="secondary"
          onPress={() => {
            void attempt(async () => {
              const r = await unwrap(api.items.copy({ extensionId: ext.id }));
              notify({ title: t('ext.copiedEvents', { count: r.ids.length }) });
            }, t('ext.failed'));
          }}
        >
          {t('ext.copyEvents')}
        </Button>
      )}
      <strong>{t('ext.activity')}</strong>
      <Activity id={ext.id} />
    </div>
  );
}

export function UninstallButton({ ext }: { readonly ext: ExtensionInfoDto }): ReactNode {
  const [removing, setRemoving] = useState(false);
  const [deleteItems, setDeleteItems] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        onPress={() => {
          setRemoving(true);
        }}
      >
        {t('ext.uninstall')}
      </Button>
      <AlertDialog
        title={t('ext.uninstallTitle', { name: ext.name })}
        isOpen={removing}
        onOpenChange={setRemoving}
        confirmLabel={t('ext.uninstall')}
        tone="danger"
        onConfirm={() => {
          setRemoving(false);
          void attempt(async () => {
            await unwrap(api.extensions.uninstall({ id: ext.id, deleteItems }));
            refresh();
          }, t('ext.failed'));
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
    </>
  );
}

/** The install page: the consent for the package that was picked or fetched. */
export function InstallPage(): ReactNode {
  const pending = useInstall((s) => s.pending);
  const list = useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api.extensions.list({})),
  });
  if (pending === undefined) return null;
  return (
    <div style={{ padding: 16, display: 'grid', gap: 12, alignContent: 'start' }}>
      <Consent
        key={pending.token}
        pending={pending}
        current={(list.data ?? []).find((e) => e.id === pending.id)}
        onDone={(installed) => {
          const updated = (list.data ?? []).some((e) => e.id === pending.id);
          useInstall.setState({ pending: undefined });
          closePage('install');
          if (installed || updated) openPage(`extension:${pending.id}`);
        }}
      />
    </div>
  );
}
