/** Time zones as people write them on posters and in mail. */
import type { IanaZone } from '../time/time.js';
import { parseZone } from '../time/time.js';

export interface ZoneGuess {
  readonly zone: IanaZone;
  /** Why the user should look again. */
  readonly note?: string;
}

const FIXED: Readonly<Record<string, string>> = {
  UTC: 'UTC',
  GMT: 'UTC',
  Z: 'UTC',
  ET: 'America/New_York',
  EST: 'America/New_York',
  EDT: 'America/New_York',
  MT: 'America/Denver',
  MST: 'America/Denver',
  MDT: 'America/Denver',
  PT: 'America/Los_Angeles',
  PST: 'America/Los_Angeles',
  PDT: 'America/Los_Angeles',
  CT: 'America/Chicago',
  CDT: 'America/Chicago',
  CET: 'Europe/Paris',
  CEST: 'Europe/Paris',
  EET: 'Europe/Athens',
  EEST: 'Europe/Athens',
  GST: 'Asia/Dubai',
  SGT: 'Asia/Singapore',
  HKT: 'Asia/Hong_Kong',
  JST: 'Asia/Tokyo',
  KST: 'Asia/Seoul',
  AEST: 'Australia/Sydney',
  AEDT: 'Australia/Sydney',
};

/** The zone `text` means for someone in `userZone`; their own zone when it means nothing here. */
export function guessZone(
  written: string | undefined,
  userZone: IanaZone,
  locale: string,
): ZoneGuess {
  if (written === undefined) return { zone: userZone };
  const key = written
    .toUpperCase()
    .replace(/\s*TIME$/, '')
    .trim();
  if (key === 'IST') {
    if (/-IE$/i.test(locale)) return { zone: 'Europe/Dublin' as IanaZone };
    if (userZone === 'Asia/Kolkata' || userZone === 'Asia/Calcutta' || /-IN$/i.test(locale)) {
      return { zone: 'Asia/Kolkata' as IanaZone };
    }
    return { zone: 'Asia/Kolkata' as IanaZone, note: '"IST" was read as India time' };
  }
  if (key === 'CST') {
    return { zone: 'America/Chicago' as IanaZone, note: '"CST" was read as US Central time' };
  }
  if (key === 'BST') {
    return { zone: 'Europe/London' as IanaZone, note: '"BST" was read as British time' };
  }
  const fixed = FIXED[key];
  if (fixed !== undefined) return { zone: fixed as IanaZone };
  const named = written.includes('/') ? parseZone(written) : undefined;
  if (named?.ok === true) return { zone: named.value };
  return { zone: userZone, note: `Time zone "${written}" is not known; yours was used` };
}
