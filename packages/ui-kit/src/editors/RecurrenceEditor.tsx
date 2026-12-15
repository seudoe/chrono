import {
  instantFromEpochMs,
  instantToEpochMs,
  isPlainDateString,
  nextOccurrences,
  parseRRule,
  WEEKDAYS,
  type Instant,
  type Item,
  type PlainDate,
  type Recurrence,
  type RecurrenceException,
  type Weekday,
} from '@kalends/core';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '../forms/Button.js';
import { Checkbox, SegmentedControl } from '../forms/Choices.js';
import { Select } from '../forms/Select.js';
import { NumberField, TextField } from '../forms/TextField.js';
import { useI18n } from '../i18n/I18nProvider.js';
import type { Translator } from '../i18n/translator.js';
import { cx } from '../utils/props.js';
import { DateInput } from './DateTime.js';
import styles from './editors.module.css';
import {
  anchorWeekday,
  dateText,
  defaultDraft,
  describeRecurrence,
  draftFromRecurrence,
  minInterval,
  monthlyModes,
  ordinalText,
  presetLabel,
  presetOf,
  PRESETS,
  recurrenceForPreset,
  recurrenceFromDraft,
  REPEAT_UNITS,
  skipApplies,
  weekdayName,
  type Anchor,
  type EndMode,
  type MonthlyMode,
  type Preset,
  type RecurrenceDraft,
  type RepeatUnit,
  type SkipMode,
} from './recurrence-model.js';

const PREVIEW_COUNT = 5;

export interface RecurrenceEditorProps {
  readonly value: Recurrence | undefined;
  readonly onChange: (value: Recurrence | undefined) => void;
  /** The item's start the rule hangs off. */
  readonly anchor: Anchor;
  /** The series item; when given, the next occurrences are previewed. */
  readonly series?: Item | undefined;
  readonly exceptions?: readonly RecurrenceException[] | undefined;
  /** Preview occurrences after this instant (default: now). */
  readonly previewFrom?: Instant | undefined;
  readonly className?: string | undefined;
}

/**
 * Repeat editor: a preset picker, a custom form (interval, unit, weekdays, monthly mode, skip,
 * ends) with a live summary, a raw RRULE fallback for rules the form cannot show, and a preview of
 * the next occurrences.
 */
export function RecurrenceEditor({
  value,
  onChange,
  anchor,
  series,
  exceptions,
  previewFrom,
  className,
}: RecurrenceEditorProps): ReactNode {
  const i18n = useI18n();
  const { t } = i18n;
  const preset = presetOf(value, anchor);
  const [customOpen, setCustomOpen] = useState(false);
  const [rawOpen, setRawOpen] = useState(false);
  const draft = draftFromRecurrence(value, anchor);
  const mode: 'preset' | 'custom' | 'raw' =
    value !== undefined && (rawOpen || draft === null)
      ? 'raw'
      : preset === 'custom' || customOpen
        ? 'custom'
        : 'preset';

  const pickPreset = (p: Preset): void => {
    setRawOpen(false);
    if (p === 'custom') {
      setCustomOpen(true);
      if (value === undefined) onChange(recurrenceFromDraft(defaultDraft(anchor), anchor));
      return;
    }
    setCustomOpen(false);
    const rec = recurrenceForPreset(p, anchor);
    onChange(rec ?? undefined);
  };

  return (
    <div className={cx(styles.stack, className)}>
      <Select<Preset>
        label={t('recurrence.repeat')}
        options={PRESETS.map((p) => ({ id: p, label: presetLabel(p, anchor, i18n) }))}
        value={mode === 'preset' ? preset : 'custom'}
        onChange={(k) => {
          pickPreset(k as Preset);
        }}
      />
      {mode === 'custom' && draft !== null ? (
        <CustomForm
          draft={draft}
          anchor={anchor}
          i18n={i18n}
          onChange={(d) => {
            onChange(recurrenceFromDraft(d, anchor));
          }}
          onEditRaw={() => {
            setRawOpen(true);
          }}
        />
      ) : null}
      {mode === 'raw' && value !== undefined ? <RawRule value={value} onChange={onChange} /> : null}
      {value !== undefined ? (
        <p className={styles.summary} aria-live="polite">
          {describeRecurrence(value, anchor, i18n)}
        </p>
      ) : null}
      {value !== undefined && series !== undefined ? (
        <Preview
          series={series}
          value={value}
          exceptions={exceptions ?? []}
          from={previewFrom}
          anchor={anchor}
          i18n={i18n}
        />
      ) : null}
    </div>
  );
}

interface CustomFormProps {
  readonly draft: RecurrenceDraft;
  readonly anchor: Anchor;
  readonly i18n: Translator;
  readonly onChange: (draft: RecurrenceDraft) => void;
  readonly onEditRaw: () => void;
}

function CustomForm({ draft, anchor, i18n, onChange, onEditRaw }: CustomFormProps): ReactNode {
  const { t, locale } = i18n;
  const set = (patch: Partial<RecurrenceDraft>): void => {
    onChange({ ...draft, ...patch });
  };
  const weekdays = draft.weekdays.length > 0 ? draft.weekdays : [anchorWeekday(anchor)];
  const toggleWeekday = (wd: Weekday, on: boolean): void => {
    const next = WEEKDAYS.filter((w) => (w === wd ? on : weekdays.includes(w)));
    // Never leave the set empty: an empty list means "the anchor's weekday".
    set({ weekdays: next });
  };
  const months = monthlyModes(anchor);

  return (
    <fieldset className={styles.fieldset}>
      <div className={styles.row}>
        <NumberField
          label={t('recurrence.every')}
          value={draft.interval}
          minValue={minInterval(draft.unit)}
          step={1}
          onChange={(n) => {
            if (Number.isFinite(n))
              set({ interval: Math.max(minInterval(draft.unit), Math.round(n)) });
          }}
        />
        <Select<RepeatUnit>
          label={t('recurrence.unit')}
          options={REPEAT_UNITS.map((u) => ({
            id: u,
            label: t(`recurrence.unit.${u}`, { n: draft.interval }),
          }))}
          value={draft.unit}
          onChange={(k) => {
            const unit = k as RepeatUnit;
            set({ unit, interval: Math.max(minInterval(unit), draft.interval) });
          }}
        />
      </div>
      {draft.unit === 'weeks' ? (
        <div role="group" aria-label={t('recurrence.on')} className={styles.row}>
          {WEEKDAYS.map((wd) => (
            <Checkbox
              key={wd}
              isSelected={weekdays.includes(wd)}
              isDisabled={weekdays.length === 1 && weekdays.includes(wd)}
              onChange={(on) => {
                toggleWeekday(wd, on);
              }}
            >
              {weekdayName(wd, locale, 'short')}
            </Checkbox>
          ))}
        </div>
      ) : null}
      {draft.unit === 'months' ? (
        <Select<MonthlyMode>
          label={t('recurrence.on')}
          options={months.map((m) => ({ id: m, label: monthlyLabel(m, anchor, i18n) }))}
          value={draft.monthly}
          onChange={(k) => {
            set({ monthly: k as MonthlyMode });
          }}
        />
      ) : null}
      {skipApplies(draft, anchor) ? (
        <Select<SkipMode>
          label={t('recurrence.skip')}
          options={(['omit', 'backward', 'forward'] as const).map((s) => ({
            id: s,
            label: t(`recurrence.skip.${s}`),
          }))}
          value={draft.skip}
          onChange={(k) => {
            set({ skip: k as SkipMode });
          }}
        />
      ) : null}
      <SegmentedControl<EndMode>
        label={t('recurrence.ends')}
        segments={(['never', 'until', 'count'] as const).map((e) => ({
          id: e,
          label: t(`recurrence.end.${e}`),
        }))}
        value={draft.end}
        onChange={(end) => {
          set({ end, until: end === 'until' ? (draft.until ?? anchor.date) : draft.until });
        }}
      />
      {draft.end === 'count' ? (
        <NumberField
          label={t('recurrence.occurrences')}
          value={draft.count}
          minValue={1}
          step={1}
          onChange={(n) => {
            if (Number.isFinite(n)) set({ count: Math.max(1, Math.round(n)) });
          }}
        />
      ) : null}
      {draft.end === 'until' ? (
        <DateInput
          label={t('recurrence.end.until')}
          value={draft.until ?? anchor.date}
          onChange={(until) => {
            set({ until });
          }}
        />
      ) : null}
      <div>
        <Button variant="ghost" onPress={onEditRaw}>
          {t('recurrence.editRaw')}
        </Button>
      </div>
    </fieldset>
  );
}

function monthlyLabel(mode: MonthlyMode, anchor: Anchor, i18n: Translator): string {
  if (mode === 'monthday') {
    return i18n.t('recurrence.monthly.monthday', { day: Number(anchor.date.slice(8, 10)) });
  }
  return i18n.t('recurrence.monthly.weekday', {
    ordinal: ordinalText(mode, anchor, i18n),
    weekday: weekdayName(anchorWeekday(anchor), i18n.locale),
  });
}

interface RawRuleProps {
  readonly value: Recurrence;
  readonly onChange: (value: Recurrence) => void;
}

/** Text fallback. Keeps the typed text locally and only reports a rule once it parses. */
function RawRule({ value, onChange }: RawRuleProps): ReactNode {
  const { t } = useI18n();
  const initial = value.kind === 'rule' ? value.rrule : '';
  const [text, setText] = useState(initial);
  const parsed = useMemo(
    () => (text.trim() === '' ? null : parseRRule(text.trim(), { allowSubDaily: true })),
    [text],
  );
  const error =
    parsed === null
      ? undefined
      : parsed.ok
        ? undefined
        : t('recurrence.rawInvalid', { reason: parsed.error.message });

  return (
    <TextField
      label={t('recurrence.raw')}
      description={t('recurrence.rawHelp')}
      errorMessage={error}
      value={text}
      onChange={(next) => {
        setText(next);
        const r = next.trim() === '' ? null : parseRRule(next.trim(), { allowSubDaily: true });
        if (r?.ok === true) {
          const base = value.kind === 'rule' ? value : { kind: 'rule' as const };
          onChange({ ...base, kind: 'rule', rrule: next.trim() });
        }
      }}
    />
  );
}

interface PreviewProps {
  readonly series: Item;
  readonly value: Recurrence;
  readonly exceptions: readonly RecurrenceException[];
  readonly from: Instant | undefined;
  readonly anchor: Anchor;
  readonly i18n: Translator;
}

function Preview({ series, value, exceptions, from, anchor, i18n }: PreviewProps): ReactNode {
  const { t, locale } = i18n;
  const [now] = useState(() => Date.now());
  const items = useMemo(() => {
    const after = from ?? instantFromEpochMs(now);
    const r = nextOccurrences({ ...series, recurrence: value }, exceptions, after, PREVIEW_COUNT, {
      viewerZone: anchor.zone,
    });
    return r.ok ? r.value : [];
  }, [series, value, exceptions, from, anchor.zone, now]);

  return (
    <section aria-label={t('recurrence.preview')} className={styles.stack}>
      <h4 className={styles.legend}>{t('recurrence.preview')}</h4>
      {items.length === 0 ? (
        <p className={styles.muted}>{t('recurrence.previewEmpty')}</p>
      ) : (
        <ul className={styles.list}>
          {items.map((o) => (
            <li key={o.recurrenceId} className={styles.listItem}>
              {occurrenceText(o.recurrenceId, anchor, locale)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function occurrenceText(id: Instant | PlainDate, anchor: Anchor, locale: string): string {
  if (isPlainDateString(id)) return dateText(id, locale);
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: anchor.zone,
  }).format(new Date(instantToEpochMs(id)));
}
