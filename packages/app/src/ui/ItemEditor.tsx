/**
 * Host-agnostic item editor (prompt 04 §6.3): it renders and validates one editable value and
 * reports saves; where it is mounted (the secondary sidebar today, a tab later) is the host's call.
 */
import { useId, useMemo, type ReactNode } from 'react';
import {
  dateInZone,
  type Alert,
  type AlertId,
  type Directory,
  type DirectoryId,
  type IanaZone,
  type Instant,
  type ItemId,
  type ItemTemporal,
  type Recurrence,
  type RecurrenceException,
  type SemanticType,
  type Status,
  type Availability,
} from '@kalends/core';
import {
  AlertsEditor,
  AvailabilityPicker,
  Button,
  DirectoryPicker,
  InlineMessage,
  PriorityPicker,
  RecurrenceEditor,
  SemanticTypePicker,
  StatusPicker,
  TagInput,
  TemporalEditor,
  TextArea,
  TextField,
  temporalIssues,
  type Anchor,
} from '@kalends/ui-kit';
import { createDirectory } from './actions.js';
import { t } from './i18n.js';
import type { Viewer } from './viewer.js';

/** Everything the editor changes. Optional text fields use '' for "none". */
export interface EditorValue {
  title: string;
  semanticType: SemanticType;
  status: Status;
  priority: 0 | 1 | 2 | 3 | 4;
  availability: Availability;
  temporal: ItemTemporal;
  recurrence: Recurrence | undefined;
  location: string;
  url: string;
  description: string;
  tags: string[];
  directoryId: DirectoryId | null;
  alerts: Alert[];
}

export interface ItemEditorProps {
  readonly value: EditorValue;
  readonly onChange: (next: EditorValue) => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
  readonly itemId: ItemId | null;
  readonly directories: readonly Directory[];
  readonly viewer: Viewer;
  readonly exceptions?: readonly RecurrenceException[] | undefined;
  readonly saving?: boolean | undefined;
  readonly error?: string | undefined;
  /** Editing one occurrence: the recurrence rule is the series' and is not editable here. */
  readonly occurrence?: boolean | undefined;
  readonly isNew: boolean;
  /** An extension owns what this event says and when it is: only the person's own fields show. */
  readonly locked?: boolean | undefined;
}

const anchorOf = (temporal: ItemTemporal, zone: IanaZone): Anchor => {
  if (temporal.shape === 'calendar_period') {
    return { date: temporal.startDate, zone, allDay: true };
  }
  const start = temporal.shape === 'moment' ? temporal.at : temporal.start;
  const startZone = temporal.shape === 'moment' ? temporal.zone : temporal.startZone;
  return { date: dateInZone(start, startZone), zone: startZone, allDay: false };
};

const URL_OK = /^https?:\/\/\S+$/i;

/** Problems that block saving, as message keys resolved by the caller. */
export function editorProblems(v: EditorValue): string[] {
  const out: string[] = [];
  if (v.title.trim() === '') out.push(t('editor.errTitle'));
  if (v.url !== '' && !URL_OK.test(v.url)) out.push(t('editor.errUrl'));
  if (temporalIssues(v.temporal).length > 0) out.push(t('editor.errTime'));
  return out;
}

/** A titled card that groups related fields (the secondary side bar is long; groups make it scannable). */
function Group({ title, children }: { title: string; children: ReactNode }): ReactNode {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: 10,
        border: '1px solid var(--divider-subtle)',
        borderRadius: 'var(--radius-panel)',
        background: 'var(--surface-raised)',
        boxShadow: 'var(--shadow-raised)',
      }}
    >
      <h3
        id={id}
        style={{
          margin: 0,
          font: 'var(--font-section)',
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: 'var(--text-muted)',
        }}
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

export function ItemEditor(props: ItemEditorProps): ReactNode {
  const { value: v, onChange, viewer, itemId } = props;
  const locked = props.locked === true;
  const set = <K extends keyof EditorValue>(key: K, next: EditorValue[K]): void => {
    onChange({ ...v, [key]: next });
  };
  const problems = useMemo(() => editorProblems(v), [v]);
  const anchor = anchorOf(v.temporal, viewer.zone);
  const hour12 = viewer.hourCycle === undefined ? undefined : viewer.hourCycle === 'h12';
  const defaultAt: Instant | undefined =
    v.temporal.shape === 'moment'
      ? v.temporal.at
      : v.temporal.shape === 'interval'
        ? v.temporal.start
        : undefined;
  return (
    <form
      style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 8 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (problems.length === 0) props.onSave();
      }}
    >
      <Group title={t('editor.group.basics')}>
        {locked ? (
          <InlineMessage tone="info">{t('editor.lockedNote')}</InlineMessage>
        ) : (
          <TextField
            label={t('editor.title')}
            value={v.title}
            onChange={(x) => {
              set('title', x);
            }}
            isRequired
          />
        )}
        <SemanticTypePicker
          value={v.semanticType}
          onChange={(x) => {
            set('semanticType', x);
          }}
        />
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
            gap: 8,
          }}
        >
          <StatusPicker
            type={v.semanticType}
            value={v.status}
            onChange={(x) => {
              set('status', x);
            }}
          />
          <PriorityPicker
            value={v.priority}
            onChange={(x) => {
              set('priority', x);
            }}
          />
        </div>
      </Group>
      <Group title={t('editor.group.when')}>
        {!locked && (
          <TemporalEditor
            value={v.temporal}
            onChange={(x) => {
              set('temporal', x);
            }}
            userZone={viewer.zone}
            hour12={hour12}
          />
        )}
        {!locked && props.occurrence !== true && (
          <RecurrenceEditor
            value={v.recurrence}
            onChange={(x) => {
              set('recurrence', x);
            }}
            anchor={anchor}
            exceptions={props.exceptions}
          />
        )}
        <AvailabilityPicker
          value={v.availability}
          onChange={(x) => {
            set('availability', x);
          }}
        />
      </Group>
      {!locked && (
        <Group title={t('editor.group.details')}>
          <TextField
            label={t('editor.location')}
            value={v.location}
            onChange={(x) => {
              set('location', x);
            }}
          />
          <TextField
            label={t('editor.url')}
            value={v.url}
            onChange={(x) => {
              set('url', x);
            }}
            errorMessage={v.url !== '' && !URL_OK.test(v.url) ? t('editor.errUrl') : undefined}
          />
          <TextArea
            label={t('editor.description')}
            value={v.description}
            onChange={(x) => {
              set('description', x);
            }}
          />
        </Group>
      )}
      <Group title={t('editor.group.organise')}>
        <TagInput
          label={t('editor.tags')}
          value={v.tags}
          onChange={(x) => {
            set('tags', [...x]);
          }}
        />
        <DirectoryPicker
          label={t('editor.directory')}
          directories={props.directories}
          value={v.directoryId}
          onChange={(x) => {
            set('directoryId', x);
          }}
          onCreate={(name, parentId) => {
            void createDirectory(parentId, name);
          }}
        />
      </Group>
      {props.occurrence !== true && (
        <AlertsEditor
          alerts={v.alerts}
          onChange={(x) => {
            set('alerts', x);
          }}
          itemId={itemId ?? ('new' as ItemId)}
          zone={viewer.zone}
          hour12={hour12}
          defaultAt={defaultAt}
          newId={() => `new-${crypto.randomUUID()}` as AlertId}
        />
      )}
      {props.error !== undefined && <InlineMessage tone="danger">{props.error}</InlineMessage>}
      {problems.map((p) => (
        <InlineMessage key={p} tone="warning">
          {p}
        </InlineMessage>
      ))}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <Button variant="secondary" onPress={props.onCancel}>
          {t('editor.cancel')}
        </Button>
        <Button
          type="submit"
          variant="primary"
          isDisabled={problems.length > 0 || props.saving === true}
        >
          {props.isNew ? t('editor.create') : t('editor.save')}
        </Button>
      </div>
    </form>
  );
}
