import { useMemo, useState, type ReactNode } from 'react';
import { addDays, type Directory, type ItemTemporal } from '@kalends/core';
import { Button, Dialog, InlineMessage, Select, TextField, useI18n } from '@kalends/ui-kit';
import { api, unwrap } from './api.js';
import { attempt, notify } from './actions.js';
import { t } from './i18n.js';
import { useDirectories } from './queries.js';
import { parseQuickAdd } from './quickAddParser.js';
import { useUi } from './store.js';
import type { Viewer } from './viewer.js';

const describeWhen = (tmp: ItemTemporal, viewer: Viewer): string => {
  const f = (iso: string, o: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat(viewer.locale, { timeZone: viewer.zone, ...o }).format(Date.parse(iso));
  const day: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
  const time: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
  if (tmp.shape === 'calendar_period') return `${tmp.startDate} (${t('quick.allDay')})`;
  if (tmp.shape === 'moment') return `${f(tmp.at, day)}, ${f(tmp.at, time)}`;
  return `${f(tmp.start, day)}, ${f(tmp.start, time)} – ${f(tmp.end, time)}`;
};

export function QuickAdd({ viewer }: { readonly viewer: Viewer }): ReactNode {
  const kit = useI18n();
  const open = useUi((s) => s.quickAddOpen);
  const dirData = useDirectories().data;
  const dirs: readonly Directory[] = useMemo(() => dirData ?? [], [dirData]);
  const [now, setNow] = useState(0);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(
    () => parseQuickAdd(text, { zone: viewer.zone, now, directories: dirs }),
    [text, viewer.zone, dirs, now],
  );
  const directoryId = parsed.directoryId ?? Object.values(picked)[0] ?? null;
  const unresolved = parsed.ambiguities.filter((a) => picked[a.input] === undefined);
  const temporal: ItemTemporal = parsed.temporal ?? {
    shape: 'calendar_period',
    startDate: viewer.today,
    endDate: addDays(viewer.today, 1),
    granularity: 'day',
  };
  const canAdd = parsed.title !== '' && unresolved.length === 0 && !busy;

  const close = (): void => {
    useUi.getState().set({ quickAddOpen: false });
    setText('');
    setPicked({});
  };

  const create = async (andEdit: boolean): Promise<void> => {
    if (!canAdd) return;
    setBusy(true);
    const item = await attempt(
      () =>
        unwrap(
          api.items.create({
            draft: {
              title: parsed.title,
              semanticType: parsed.semanticType,
              temporal,
              tags: parsed.tags,
              directoryId,
              ...(parsed.priority === undefined ? {} : { priority: parsed.priority }),
            },
          }),
        ),
      t('quick.failed'),
    );
    setBusy(false);
    if (item === undefined) return;
    close();
    notify({ title: t('quick.added', { title: item.title }), tone: 'success' });
    useUi.getState().select(item.id);
    if (andEdit) useUi.getState().set({ editing: true });
  };

  return (
    <Dialog
      title={t('quick.title')}
      isOpen={open}
      onOpenChange={(o) => {
        if (!o) close();
      }}
      width="large"
      actions={
        <>
          <Button variant="secondary" onPress={close}>
            {t('quick.cancel')}
          </Button>
          <Button
            variant="secondary"
            isDisabled={!canAdd}
            onPress={() => {
              void create(true);
            }}
          >
            {t('quick.editMore')}
          </Button>
          <Button
            variant="primary"
            isDisabled={!canAdd}
            onPress={() => {
              void create(false);
            }}
          >
            {t('quick.add')}
          </Button>
        </>
      }
    >
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          void create(false);
        }}
      >
        <TextField
          label={t('quick.label')}
          value={text}
          onChange={(x) => {
            setNow(Date.now());
            setText(x);
          }}
          placeholder={t('quick.placeholder')}
        />
        {text.trim() !== '' && (
          <dl
            aria-label={t('quick.preview')}
            style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px', margin: 0 }}
          >
            <dt>{t('quick.fieldTitle')}</dt>
            <dd style={{ margin: 0 }}>
              {parsed.title === '' ? t('quick.needTitle') : parsed.title}
            </dd>
            <dt>{t('quick.fieldType')}</dt>
            <dd style={{ margin: 0 }}>{kit.t(`type.${parsed.semanticType}`)}</dd>
            <dt>{t('quick.fieldWhen')}</dt>
            <dd style={{ margin: 0 }}>{describeWhen(temporal, viewer)}</dd>
            {parsed.priority !== undefined && (
              <>
                <dt>{t('quick.fieldPriority')}</dt>
                <dd style={{ margin: 0 }}>{parsed.priority}</dd>
              </>
            )}
            {parsed.tags.length > 0 && (
              <>
                <dt>{t('quick.fieldTags')}</dt>
                <dd style={{ margin: 0 }}>{parsed.tags.map((x) => `#${x}`).join(' ')}</dd>
              </>
            )}
            {directoryId !== null && (
              <>
                <dt>{t('quick.fieldDirectory')}</dt>
                <dd style={{ margin: 0 }}>{dirs.find((d) => d.id === directoryId)?.name}</dd>
              </>
            )}
          </dl>
        )}
        {text.trim() !== '' && parsed.temporal === undefined && (
          <InlineMessage tone="info">{t('quick.noDate')}</InlineMessage>
        )}
        {parsed.unknownDirectory !== undefined && (
          <InlineMessage tone="warning">
            {t('quick.unknownDir', { path: parsed.unknownDirectory })}
          </InlineMessage>
        )}
        {unresolved.map((a) => (
          <Select
            key={a.input}
            label={t('quick.pickDir', { path: a.input })}
            options={a.options.map((d) => ({ id: d.id, label: d.name }))}
            value={picked[a.input] ?? null}
            onChange={(k) => {
              if (k !== null) setPicked({ ...picked, [a.input]: String(k) });
            }}
          />
        ))}
      </form>
    </Dialog>
  );
}
