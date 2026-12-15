import { useMemo } from 'react';
import type { IanaZone, PlainDate } from '@kalends/core';
import { useProfile, useSettings } from './queries.js';
import { todayIn } from './time.js';

export interface Viewer {
  readonly zone: IanaZone;
  readonly weekStart: number;
  readonly hourCycle: 'h12' | 'h23' | undefined;
  readonly locale: string;
  readonly today: PlainDate;
  readonly theme: 'light' | 'dark' | 'system';
  readonly density: 'compact' | 'comfortable';
  readonly workingHours: { start: number; end: number };
  readonly snapMinutes: 5 | 15 | 30;
}

/** Viewer preferences from settings, with the system zone and locale as defaults. */
export function useViewer(): Viewer {
  const settings = useSettings().data;
  const profile = useProfile().data;
  return useMemo(() => {
    const s = settings ?? {};
    const zone = ((s['general.zone'] as string | undefined) ??
      profile?.systemZone ??
      'UTC') as IanaZone;
    const info = (
      new Intl.Locale(navigator.language) as unknown as { weekInfo?: { firstDay: number } }
    ).weekInfo;
    return {
      zone,
      weekStart: (s['general.weekStart'] as number | undefined) ?? info?.firstDay ?? 1,
      hourCycle: s['general.hourCycle'] as 'h12' | 'h23' | undefined,
      locale: navigator.language,
      today: todayIn(zone),
      theme: (s['appearance.theme'] as Viewer['theme'] | undefined) ?? 'system',
      density: (s['appearance.density'] as Viewer['density'] | undefined) ?? 'comfortable',
      workingHours: (s['calendar.workingHours'] as Viewer['workingHours'] | undefined) ?? {
        start: 540,
        end: 1020,
      },
      snapMinutes: (s['calendar.snapMinutes'] as Viewer['snapMinutes'] | undefined) ?? 15,
    };
  }, [settings, profile]);
}
