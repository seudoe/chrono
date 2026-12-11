import { describe, expect, it } from 'vitest';
import { fromForm, settingsSchema, toForm, validZone } from './settingsModel.js';

describe('settings model', () => {
  it('describes every settings group', () => {
    const schema = settingsSchema() as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties)).toEqual(['general', 'appearance', 'calendar', 'alerts']);
  });

  it('fills defaults when nothing is stored', () => {
    expect(toForm({})).toEqual({
      general: { weekStart: 'monday', hourCycle: 'auto', zone: '' },
      appearance: { theme: 'system', density: 'comfortable' },
      calendar: { snapMinutes: '15', workStart: 9, workEnd: 17 },
      alerts: {
        quietEnabled: false,
        quietStart: '22:00',
        quietEnd: '07:00',
        quietCritical: false,
        missedGraceMinutes: 30,
      },
    });
  });

  it('maps stored values into the form', () => {
    const form = toForm({
      'general.weekStart': 7,
      'general.hourCycle': 'h23',
      'general.zone': 'Europe/London',
      'appearance.theme': 'dark',
      'appearance.density': 'compact',
      'calendar.snapMinutes': 30,
      'calendar.workingHours': { start: 510, end: 1050 },
      'alerts.quietHours': { enabled: true, start: '23:00', end: '06:30', allowCritical: true },
      'alerts.missedGraceMinutes': 45,
    });
    expect(form).toMatchObject({
      general: { weekStart: 'sunday', hourCycle: 'h23', zone: 'Europe/London' },
      appearance: { theme: 'dark', density: 'compact' },
      calendar: { snapMinutes: '30', workStart: 8, workEnd: 18 },
      alerts: {
        quietEnabled: true,
        quietStart: '23:00',
        quietEnd: '06:30',
        quietCritical: true,
        missedGraceMinutes: 45,
      },
    });
  });

  it('reads week start values 0 and 6 as Sunday and Saturday', () => {
    expect(toForm({ 'general.weekStart': 0 }).general).toMatchObject({ weekStart: 'sunday' });
    expect(toForm({ 'general.weekStart': 6 }).general).toMatchObject({ weekStart: 'saturday' });
  });

  it('flattens a valid form to storage keys', () => {
    const out = fromForm({
      general: { weekStart: 'saturday', hourCycle: 'h12', zone: 'Asia/Kolkata' },
      appearance: { theme: 'light', density: 'compact' },
      calendar: { snapMinutes: '5', workStart: 8, workEnd: 18 },
      alerts: {
        quietEnabled: true,
        quietStart: '21:30',
        quietEnd: '06:00',
        quietCritical: false,
        missedGraceMinutes: 60,
      },
    });
    expect(out).toEqual({
      'general.weekStart': 6,
      'general.hourCycle': 'h12',
      'general.zone': 'Asia/Kolkata',
      'appearance.theme': 'light',
      'appearance.density': 'compact',
      'calendar.snapMinutes': 5,
      'calendar.workingHours': { start: 480, end: 1080 },
      'alerts.quietHours': { enabled: true, start: '21:30', end: '06:00', allowCritical: false },
      'alerts.missedGraceMinutes': 60,
    });
  });

  it('leaves out invalid values and clears defaults', () => {
    const out = fromForm({
      general: { weekStart: 'monday', hourCycle: 'auto', zone: 'Not/AZone' },
      calendar: { snapMinutes: '15', workStart: 18, workEnd: 9 },
      alerts: { quietStart: '25:00', quietEnd: '07:00', missedGraceMinutes: 0 },
    });
    expect(out['general.hourCycle']).toBeUndefined();
    expect(out['general.zone']).toBeUndefined();
    expect(out).not.toHaveProperty('calendar.workingHours');
    expect(out).not.toHaveProperty('alerts.quietHours');
    expect(out).not.toHaveProperty('alerts.missedGraceMinutes');
    expect(fromForm({})['general.zone']).toBeUndefined();
    expect(fromForm({ general: { zone: '' } })['general.zone']).toBeUndefined();
  });

  it('validates time zones', () => {
    expect(validZone('UTC')).toBe(true);
    expect(validZone('America/New_York')).toBe(true);
    expect(validZone('Mars/Olympus')).toBe(false);
  });
});
