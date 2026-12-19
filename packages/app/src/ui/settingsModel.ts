/**
 * The settings schema and its mapping to the flat `settings` keys the rest of the app reads
 * (prompt 04 §9). The form edits a nested object; storage stays one JSON value per key.
 */
import type { JsonObject, JsonSchema, JsonValue } from '@synqroy/ui-kit';
import { t } from './i18n.js';

type Flat = Readonly<Record<string, unknown>>;

const WEEK_START = { monday: 1, saturday: 6, sunday: 7 } as const;
const weekName = (n: unknown): string =>
  n === 6 ? 'saturday' : n === 7 || n === 0 ? 'sunday' : 'monday';

export function settingsSchema(): JsonSchema {
  const str = (title: string, values: readonly string[], description?: string): JsonSchema => ({
    type: 'string',
    title,
    enum: values,
    enumLabels: Object.fromEntries(
      values.map((v) => [v, t(`settings.opt.${v}` as Parameters<typeof t>[0])]),
    ),
    ...(description === undefined ? {} : { description }),
  });
  return {
    type: 'object',
    properties: {
      general: {
        type: 'object',
        title: t('settings.general'),
        properties: {
          weekStart: str(t('settings.weekStart'), Object.keys(WEEK_START)),
          hourCycle: str(t('settings.hourCycle'), ['auto', 'h12', 'h23']),
          zone: {
            type: 'string',
            title: t('settings.zone'),
            description: t('settings.zoneHelp'),
            maxLength: 64,
          },
        },
      },
      appearance: {
        type: 'object',
        title: t('settings.appearance'),
        properties: {
          theme: str(t('settings.theme'), ['system', 'light', 'dark']),
          density: str(t('settings.density'), ['comfortable', 'compact']),
        },
      },
      calendar: {
        type: 'object',
        title: t('settings.calendar'),
        properties: {
          snapMinutes: str(t('settings.snap'), ['5', '15', '30']),
          workStart: { type: 'integer', title: t('settings.workStart'), minimum: 0, maximum: 23 },
          workEnd: { type: 'integer', title: t('settings.workEnd'), minimum: 1, maximum: 24 },
        },
      },
      alerts: {
        type: 'object',
        title: t('settings.alerts'),
        properties: {
          quietEnabled: { type: 'boolean', title: t('settings.quietEnabled') },
          quietStart: {
            type: 'string',
            title: t('settings.quietStart'),
            pattern: '^([01]\\d|2[0-3]):[0-5]\\d$',
          },
          quietEnd: {
            type: 'string',
            title: t('settings.quietEnd'),
            pattern: '^([01]\\d|2[0-3]):[0-5]\\d$',
          },
          quietCritical: { type: 'boolean', title: t('settings.quietCritical') },
          missedGraceMinutes: {
            type: 'integer',
            title: t('settings.missedGrace'),
            description: t('settings.missedGraceHelp'),
            minimum: 1,
            maximum: 1440,
          },
        },
      },
    },
  };
}

/** Flat stored settings → the nested form value (defaults filled in). */
export function toForm(flat: Flat): JsonObject {
  const wh = (flat['calendar.workingHours'] as { start: number; end: number } | undefined) ?? {
    start: 540,
    end: 1020,
  };
  const q = (flat['alerts.quietHours'] as Record<string, unknown> | undefined) ?? {};
  return {
    general: {
      weekStart: weekName(flat['general.weekStart']),
      hourCycle: (flat['general.hourCycle'] as string | undefined) ?? 'auto',
      zone: (flat['general.zone'] as string | undefined) ?? '',
    },
    appearance: {
      theme: (flat['appearance.theme'] as string | undefined) ?? 'system',
      density: (flat['appearance.density'] as string | undefined) ?? 'comfortable',
    },
    calendar: {
      snapMinutes: String((flat['calendar.snapMinutes'] as number | undefined) ?? 15),
      workStart: Math.floor(wh.start / 60),
      workEnd: Math.ceil(wh.end / 60),
    },
    alerts: {
      quietEnabled: q.enabled === true,
      quietStart: typeof q.start === 'string' ? q.start : '22:00',
      quietEnd: typeof q.end === 'string' ? q.end : '07:00',
      quietCritical: q.allowCritical === true,
      missedGraceMinutes: (flat['alerts.missedGraceMinutes'] as number | undefined) ?? 30,
    },
  };
}

/** The nested form value → the flat keys to store. Invalid values are left out. */
export function fromForm(v: JsonObject): Record<string, unknown> {
  const g = (v.general ?? {}) as JsonObject;
  const a = (v.appearance ?? {}) as JsonObject;
  const c = (v.calendar ?? {}) as JsonObject;
  const al = (v.alerts ?? {}) as JsonObject;
  const out: Record<string, unknown> = {};
  const week = WEEK_START[g.weekStart as keyof typeof WEEK_START];
  out['general.weekStart'] = week;
  out['general.hourCycle'] = g.hourCycle === 'auto' ? undefined : g.hourCycle;
  out['general.zone'] =
    typeof g.zone === 'string' && g.zone !== '' && validZone(g.zone) ? g.zone : undefined;
  out['appearance.theme'] = a.theme;
  out['appearance.density'] = a.density;
  out['calendar.snapMinutes'] = Number(c.snapMinutes);
  const ws = Number(c.workStart);
  const we = Number(c.workEnd);
  if (Number.isFinite(ws) && Number.isFinite(we) && we > ws)
    out['calendar.workingHours'] = { start: ws * 60, end: we * 60 };
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  const start = typeof al.quietStart === 'string' && time.test(al.quietStart);
  const end = typeof al.quietEnd === 'string' && time.test(al.quietEnd);
  if (start && end)
    out['alerts.quietHours'] = {
      enabled: al.quietEnabled === true,
      start: al.quietStart,
      end: al.quietEnd,
      allowCritical: al.quietCritical === true,
    };
  const grace = Number(al.missedGraceMinutes);
  if (Number.isInteger(grace) && grace >= 1 && grace <= 1440)
    out['alerts.missedGraceMinutes'] = grace;
  return out;
}

export function validZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export type { JsonValue };
