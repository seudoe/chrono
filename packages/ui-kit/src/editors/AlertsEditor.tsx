import {
  instantFromEpochMs,
  instantToEpochMs,
  type AlertId,
  type ItemId,
  type Alert,
  type AlertTrigger,
  type IanaZone,
  type Instant,
} from '@synqroy/core';
import type { ReactNode } from 'react';
import { Button, IconButton } from '../forms/Button.js';
import { SegmentedControl, Switch } from '../forms/Choices.js';
import { Select } from '../forms/Select.js';
import { NumberField } from '../forms/TextField.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon } from '../icons/Icon.js';
import { cx } from '../utils/props.js';
import {
  offsetFromParts,
  offsetParts,
  OFFSET_UNITS,
  type OffsetDirection,
  type OffsetParts,
  type OffsetUnit,
} from './alert-model.js';
import { DateInput, TimeInput } from './DateTime.js';
import styles from './editors.module.css';
import { joinLocal, splitInstant } from './temporal-model.js';

const SEP = ' · ';

export interface AlertsEditorProps {
  readonly alerts: readonly Alert[];
  readonly onChange: (alerts: Alert[]) => void;
  /** Item the new alerts belong to. */
  readonly itemId: ItemId;
  /** Zone absolute alerts are shown and entered in. */
  readonly zone: IanaZone;
  readonly hour12?: boolean | undefined;
  /** Shown on policy/extension alerts; omit to hide the button. */
  readonly onChangePolicy?: ((alert: Alert) => void) | undefined;
  /** Id factory for new alerts (hosts pass their `IdGenerator`; defaults to a random UUID). */
  readonly newId?: (() => AlertId) | undefined;
  /** Where an alert switched to "at a set time" starts (defaults to now). */
  readonly defaultAt?: Instant | undefined;
  readonly className?: string | undefined;
}

type T = ReturnType<typeof useI18n>['t'];

/** One-line description of a trigger, used for read-only rows. */
export function alertSummary(trigger: AlertTrigger, zone: IanaZone, t: T, locale: string): string {
  if (trigger.type === 'absolute') {
    const when = new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: zone,
    }).format(instantToEpochMs(trigger.at));
    return t('alerts.summary.absolute', { when });
  }
  const parts = offsetParts(trigger.offset);
  if (parts === null) return String(trigger.offset);
  if (parts.amount === 0) return t('alerts.summary.atStart', { anchor: trigger.anchor });
  const amount = `${String(parts.amount)} ${t(`alerts.unit.${parts.unit}`, { n: parts.amount })}`;
  return t('alerts.summary.relative', {
    amount,
    direction: parts.direction,
    anchor: trigger.anchor,
  });
}

/**
 * Alerts on an item (prompt 03 §6): relative to start/end or at a set time, with a persistent
 * toggle. Policy and extension alerts are read-only, with a "Change policy" action.
 */
export function AlertsEditor({
  alerts,
  onChange,
  itemId,
  zone,
  hour12,
  onChangePolicy,
  newId = () => crypto.randomUUID() as AlertId,
  defaultAt,
  className,
}: AlertsEditorProps): ReactNode {
  const { t, locale } = useI18n();

  const replace = (id: string, next: Alert): void => {
    onChange(alerts.map((a) => (a.id === id ? next : a)));
  };
  const add = (): void => {
    onChange([
      ...alerts,
      {
        id: newId(),
        itemId,
        trigger: { type: 'relative', anchor: 'start', offset: offsetFromParts(DEFAULT_PARTS) },
        source: 'user',
        channels: ['desktop'],
        persistent: false,
        enabled: true,
      },
    ]);
  };

  return (
    <div className={cx(styles.stack, className)} role="group" aria-label={t('alerts.title')}>
      {alerts.length === 0 && <p className={styles.muted}>{t('alerts.empty')}</p>}
      <ul className={styles.list}>
        {alerts.map((alert) => (
          <li key={alert.id} className={styles.listItem}>
            {alert.source === 'user' ? (
              <UserAlertRow
                alert={alert}
                zone={zone}
                hour12={hour12}
                defaultAt={defaultAt}
                onChange={(next) => {
                  replace(alert.id, next);
                }}
                onRemove={() => {
                  onChange(alerts.filter((a) => a.id !== alert.id));
                }}
              />
            ) : (
              <div className={styles.row}>
                <Icon name="lock" size="sm" />
                <span className={styles.grow}>
                  {alertSummary(alert.trigger, zone, t, locale)}
                  <span className={styles.muted}>
                    {SEP}
                    {t(
                      alert.source === 'policy'
                        ? 'alerts.source.policy'
                        : 'alerts.source.extension',
                    )}
                  </span>
                </span>
                {onChangePolicy !== undefined && (
                  <Button
                    variant="ghost"
                    onPress={() => {
                      onChangePolicy(alert);
                    }}
                  >
                    {t('alerts.changePolicy')}
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div>
        <Button variant="secondary" icon="plus" onPress={add}>
          {t('alerts.add')}
        </Button>
      </div>
    </div>
  );
}

const DEFAULT_PARTS: OffsetParts = { amount: 15, unit: 'minutes', direction: 'before' };

function UserAlertRow({
  alert,
  zone,
  hour12,
  defaultAt,
  onChange,
  onRemove,
}: {
  readonly alert: Alert;
  readonly zone: IanaZone;
  readonly hour12: boolean | undefined;
  readonly defaultAt: Instant | undefined;
  readonly onChange: (alert: Alert) => void;
  readonly onRemove: () => void;
}): ReactNode {
  const { t, locale } = useI18n();
  const { trigger } = alert;
  const setTrigger = (next: AlertTrigger): void => {
    onChange({ ...alert, trigger: next });
  };

  const kind = (
    <SegmentedControl<'relative' | 'absolute'>
      label={t('alerts.kind')}
      segments={[
        { id: 'relative', label: t('alerts.relative') },
        { id: 'absolute', label: t('alerts.absolute') },
      ]}
      value={trigger.type}
      onChange={(k) => {
        if (k === trigger.type) return;
        setTrigger(
          k === 'absolute'
            ? { type: 'absolute', at: defaultAt ?? instantFromEpochMs(Date.now()) }
            : { type: 'relative', anchor: 'start', offset: offsetFromParts(DEFAULT_PARTS) },
        );
      }}
    />
  );

  let fields: ReactNode;
  if (trigger.type === 'absolute') {
    const { date, time } = splitInstant(trigger.at, zone);
    const setLocal = (d: typeof date, tm: string): void => {
      const joined = joinLocal(d, tm, zone);
      if (joined !== null) setTrigger({ type: 'absolute', at: joined.instant });
    };
    fields = (
      <div className={styles.row}>
        <DateInput
          label={t('alerts.atDate')}
          value={date}
          onChange={(d) => {
            setLocal(d, time);
          }}
        />
        <TimeInput
          label={t('alerts.atTime')}
          value={time}
          hour12={hour12}
          onChange={(tm) => {
            setLocal(date, tm);
          }}
        />
      </div>
    );
  } else {
    const parts = offsetParts(trigger.offset);
    if (parts === null) {
      // An offset this editor cannot express (e.g. PT1H30M): keep it, show it read-only.
      fields = <p className={styles.summary}>{alertSummary(trigger, zone, t, locale)}</p>;
    } else {
      const setParts = (patch: Partial<OffsetParts>): void => {
        setTrigger({ ...trigger, offset: offsetFromParts({ ...parts, ...patch }) });
      };
      fields = (
        <div className={styles.row}>
          <NumberField
            label={t('alerts.amount')}
            value={parts.amount}
            minValue={0}
            step={1}
            onChange={(n) => {
              if (Number.isFinite(n)) setParts({ amount: n });
            }}
          />
          <Select<OffsetUnit>
            label={t('alerts.unit')}
            options={OFFSET_UNITS.map((u) => ({
              id: u,
              label: t(`alerts.unit.${u}`, { n: parts.amount }),
            }))}
            value={parts.unit}
            onChange={(u) => {
              if (u !== null) setParts({ unit: u as OffsetUnit });
            }}
          />
          <Select<OffsetDirection>
            label={t('alerts.direction')}
            options={[
              { id: 'before', label: t('alerts.before') },
              { id: 'after', label: t('alerts.after') },
            ]}
            value={parts.direction}
            onChange={(d) => {
              if (d !== null) setParts({ direction: d as OffsetDirection });
            }}
          />
          <Select<'start' | 'end'>
            label={t('alerts.anchor')}
            options={[
              { id: 'start', label: t('alerts.anchor.start') },
              { id: 'end', label: t('alerts.anchor.end') },
            ]}
            value={trigger.anchor}
            onChange={(a) => {
              if (a !== null) setTrigger({ ...trigger, anchor: a as 'start' | 'end' });
            }}
          />
        </div>
      );
    }
  }

  return (
    <div className={styles.stack}>
      <div className={styles.row}>
        <Icon name="bell" size="sm" />
        <span className={styles.grow}>{alertSummary(trigger, zone, t, locale)}</span>
        <IconButton icon="trash" label={t('alerts.remove')} onPress={onRemove} />
      </div>
      {kind}
      {fields}
      <div className={styles.row}>
        <Switch
          isSelected={alert.persistent}
          onChange={(v) => {
            onChange({ ...alert, persistent: v });
          }}
        >
          {t('alerts.persistent')}
        </Switch>
        <Switch
          isSelected={alert.enabled}
          onChange={(v) => {
            onChange({ ...alert, enabled: v });
          }}
        >
          {t('alerts.enabled')}
        </Switch>
      </div>
    </div>
  );
}
