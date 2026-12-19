import {
  addDays,
  instantToEpochMs,
  type IanaZone,
  type Instant,
  type ItemTemporal,
  type PlainDate,
} from '@synqroy/core';
import { useState, type ReactNode } from 'react';
import { SegmentedControl, Switch } from '../forms/Choices.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { cx } from '../utils/props.js';
import { DateInput, TimeInput, ZonePicker } from './DateTime.js';
import styles from './editors.module.css';
import {
  convertShape,
  joinLocal,
  shiftInstant,
  splitInstant,
  temporalIssues,
  type TemporalShape,
} from './temporal-model.js';

export interface TemporalEditorProps {
  readonly value: ItemTemporal;
  readonly onChange: (value: ItemTemporal) => void;
  /** Zone used when a period becomes timed, and listed first in zone pickers. */
  readonly userZone: IanaZone;
  readonly hour12?: boolean | undefined;
  readonly className?: string | undefined;
}

interface GapNote {
  readonly time: string;
  readonly adjusted: string;
}

/**
 * Edits an item's timing (prompt 03 §6): a moment, an interval or a calendar period. Times are
 * edited as wall-clock values in their zone; a time that falls in a DST gap is moved forward and
 * the change is explained. Reversed and zero-length ranges are flagged on the end fields.
 */
export function TemporalEditor({
  value,
  onChange,
  userZone,
  hour12,
  className,
}: TemporalEditorProps): ReactNode {
  const { t } = useI18n();
  const [gap, setGap] = useState<GapNote | null>(null);
  const [differentEnd, setDifferentEnd] = useState(
    value.shape === 'interval' && value.endZone !== value.startZone,
  );

  const issues = temporalIssues(value);
  const endIssue = issues.find((i) => i.field === 'end');
  const endError = endIssue ? t(`temporal.error.${endIssue.key}`) : undefined;
  const otherErrors = issues.flatMap((i) =>
    i.field === 'value' ? [t('temporal.error.invalid', { reason: i.reason })] : [],
  );

  /** Joins date and time in `zone`, recording a DST-gap note; null keeps the old value. */
  const join = (date: PlainDate, time: string, zone: IanaZone): Instant | null => {
    const j = joinLocal(date, time, zone);
    if (!j) return null;
    setGap(j.adjustedTime === undefined ? null : { time, adjusted: j.adjustedTime });
    return j.instant;
  };

  const shapeControl = (
    <SegmentedControl<TemporalShape>
      label={t('temporal.shape')}
      segments={[
        { id: 'moment', label: t('temporal.moment') },
        { id: 'interval', label: t('temporal.interval') },
        { id: 'calendar_period', label: t('temporal.period') },
      ]}
      value={value.shape}
      onChange={(shape) => {
        setGap(null);
        setDifferentEnd(false);
        onChange(convertShape(value, shape, userZone));
      }}
    />
  );

  let body: ReactNode;
  if (value.shape === 'moment') {
    const { date, time } = splitInstant(value.at, value.zone);
    const set = (d: PlainDate, tm: string, z: IanaZone): void => {
      const at = join(d, tm, z);
      if (at) onChange({ ...value, at, zone: z });
    };
    body = (
      <div className={styles.row}>
        <DateInput
          label={t('temporal.date')}
          value={date}
          onChange={(d) => {
            set(d, time, value.zone);
          }}
        />
        <TimeInput
          label={t('temporal.time')}
          value={time}
          hour12={hour12}
          onChange={(tm) => {
            set(date, tm, value.zone);
          }}
        />
        <ZonePicker
          label={t('temporal.zone')}
          value={value.zone}
          userZone={userZone}
          onChange={(z) => {
            set(date, time, z as IanaZone);
          }}
        />
      </div>
    );
  } else if (value.shape === 'interval') {
    const s = splitInstant(value.start, value.startZone);
    const e = splitInstant(value.end, value.endZone);
    const setStart = (d: PlainDate, tm: string, z: IanaZone): void => {
      const start = join(d, tm, z);
      if (!start) return;
      // Moving the start keeps the length, as calendars usually do.
      const delta = instantToEpochMs(start) - instantToEpochMs(value.start);
      onChange({
        ...value,
        start,
        startZone: z,
        end: shiftInstant(value.end, delta),
        endZone: differentEnd ? value.endZone : z,
      });
    };
    const setEnd = (d: PlainDate, tm: string, z: IanaZone): void => {
      const end = join(d, tm, z);
      if (end) onChange({ ...value, end, endZone: z });
    };
    body = (
      <>
        <div className={styles.row}>
          <DateInput
            label={t('temporal.startDate')}
            value={s.date}
            onChange={(d) => {
              setStart(d, s.time, value.startZone);
            }}
          />
          <TimeInput
            label={t('temporal.startTime')}
            value={s.time}
            hour12={hour12}
            onChange={(tm) => {
              setStart(s.date, tm, value.startZone);
            }}
          />
        </div>
        <div className={styles.row}>
          <DateInput
            label={t('temporal.endDate')}
            value={e.date}
            onChange={(d) => {
              setEnd(d, e.time, value.endZone);
            }}
          />
          <TimeInput
            label={t('temporal.endTime')}
            value={e.time}
            hour12={hour12}
            errorMessage={endError}
            onChange={(tm) => {
              setEnd(e.date, tm, value.endZone);
            }}
          />
        </div>
        <div className={styles.row}>
          <ZonePicker
            label={differentEnd ? t('temporal.startZone') : t('temporal.zone')}
            value={value.startZone}
            userZone={userZone}
            onChange={(z) => {
              setStart(s.date, s.time, z as IanaZone);
            }}
          />
          {differentEnd && (
            <ZonePicker
              label={t('temporal.endZone')}
              value={value.endZone}
              userZone={userZone}
              onChange={(z) => {
                setEnd(e.date, e.time, z as IanaZone);
              }}
            />
          )}
        </div>
        <Switch
          isSelected={differentEnd}
          onChange={(on) => {
            setDifferentEnd(on);
            // The end keeps its instant; only how it is shown changes.
            if (!on && value.endZone !== value.startZone) {
              onChange({ ...value, endZone: value.startZone });
            }
          }}
        >
          {t('temporal.differentEndZone')}
        </Switch>
      </>
    );
  } else {
    // The stored end date is exclusive; people edit the last day included.
    const lastDay = addDays(value.endDate, -1);
    body = (
      <div className={styles.row}>
        <DateInput
          label={t('temporal.startDate')}
          value={value.startDate}
          onChange={(d) => {
            const length = daysBetween(value.startDate, value.endDate);
            onChange({ ...value, startDate: d, endDate: addDays(d, length) });
          }}
        />
        <DateInput
          label={t('temporal.endDate')}
          value={lastDay}
          errorMessage={endError}
          onChange={(d) => {
            onChange({ ...value, endDate: addDays(d, 1) });
          }}
        />
      </div>
    );
  }

  return (
    <div className={cx(styles.stack, className)}>
      {shapeControl}
      {body}
      {gap && (
        <p className={styles.warning} role="status">
          {t('temporal.dstGap', { time: gap.time, adjusted: gap.adjusted })}
        </p>
      )}
      {otherErrors.map((msg) => (
        <p key={msg} className={styles.warning} role="alert">
          {msg}
        </p>
      ))}
    </div>
  );
}

function daysBetween(a: PlainDate, b: PlainDate): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.max(1, Math.round(ms / 86_400_000));
}
